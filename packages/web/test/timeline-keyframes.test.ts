/**
 * The keyframes of the timeline: the rows the model lists (a clip's properties under its track, a
 * group's thin row), the time base of a keyframe (relative to its clip, in video time for a
 * group), the drag of a diamond (frame grid, no two on one frame, one step), the toggle and the
 * curve, and the curve helpers (presets, shapes, handles).
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { CURVE_PRESETS } from '@ord/core/edit';
import type { EditTimeline, Group, VideoClip } from '@ord/core/edit';
import { keyDrag } from '../src/studio/timeline/key-drag.ts';
import { keyId, snapTargets } from '../src/studio/timeline/snap.ts';
import { addKey, deleteKeys, setCurve, toggleKey } from '../src/studio/timeline/key-actions.ts';
import {
  CLIP_PROPERTIES,
  animatedOf,
  isLastKey,
  isLastSelection,
  keyEdit,
  keyBase,
  keySpan,
  keyTime,
  keyTimeFor,
} from '../src/studio/timeline/key-model.ts';
import type { KeyOwner } from '../src/studio/timeline/key-model.ts';
import { timelineRows } from '../src/studio/timeline/model.ts';
import type { PointerHost } from '../src/studio/timeline/pointer.ts';
import {
  CURVE_CHOICES,
  curvePath,
  curvePoint,
  curveShape,
  plotPoint,
  presetOf,
  withHandle,
  withNumber,
} from '../src/studio/timeline/curve.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const FRAME = 1000 / 60;

function project(): StudioProject {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

const clips = (timeline: EditTimeline): VideoClip[] => timeline.video.flatMap((t) => t.clips);
/** A video clip that can move later and has room for keyframes: the results card, the last clip. */
const firstClip = (timeline: EditTimeline): VideoClip =>
  clips(timeline).find((clip) => clip.id === 'results')!;

describe('the curve helpers', () => {
  it('know their presets, and call anything else custom', () => {
    for (const choice of CURVE_CHOICES) expect(presetOf(choice.curve)).toBe(choice.id);
    expect(presetOf([0.1, 0.2, 0.3, 0.4])).toBe('custom');
    expect(CURVE_CHOICES.map((choice) => choice.id)).toEqual([
      'linear',
      'easeIn',
      'easeOut',
      'easeInOut',
      'hold',
    ]);
    expect(CURVE_CHOICES[1]!.curve).toEqual([...CURVE_PRESETS.easeIn]);
  });

  it('shape the diamond: sharp for any straight curve, rounded for eased, square for hold', () => {
    expect(curveShape([0, 0, 1, 1])).toBe('linear');
    expect(curveShape([0.25, 0.25, 0.75, 0.75])).toBe('linear');
    expect(curveShape([0.32, 0, 0.67, 0])).toBe('ease');
    expect(curveShape('hold')).toBe('hold');
  });

  it('keep a handle within x 0–1 and y −0.5–1.5, to hundredths', () => {
    expect(withHandle([0, 0, 1, 1], 0, 2, 3)).toEqual([1, 1.5, 1, 1]);
    expect(withHandle([0, 0, 1, 1], 1, -4, -9)).toEqual([0, 0, 0, -0.5]);
    expect(withHandle([0, 0, 1, 1], 0, 0.3333, 0.6666)).toEqual([0.33, 0.67, 1, 1]);
    // A hold curve starts again from linear.
    expect(withHandle('hold', 0, 0.5, 0.5)).toEqual([0.5, 0.5, 1, 1]);
  });

  it('set one of the four numbers within its limits', () => {
    expect(withNumber([0.1, 0.2, 0.3, 0.4], 0, 0.9)).toEqual([0.9, 0.2, 0.3, 0.4]);
    expect(withNumber([0.1, 0.2, 0.3, 0.4], 1, 5)).toEqual([0.1, 1.5, 0.3, 0.4]);
    expect(withNumber([0.1, 0.2, 0.3, 0.4], 2, -1)).toEqual([0.1, 0.2, 0, 0.4]);
    expect(withNumber([0.1, 0.2, 0.3, 0.4], 3, -9)).toEqual([0.1, 0.2, 0.3, -0.5]);
  });

  it('draw the curve between the corners of the plot and read a point back', () => {
    const plot = { left: 50, bottom: 150, size: 100 };
    expect(plotPoint(plot, 0, 0)).toEqual([50, 150]);
    expect(plotPoint(plot, 1, 1)).toEqual([150, 50]);
    expect(curvePoint(plot, 100, 100)).toEqual([0.5, 0.5]);
    expect(curvePath([0.5, 0, 0.5, 1], plot)).toBe('M50,150C100,150 100,50 150,50');
    expect(curvePath('hold', plot)).toBe('M50,150L150,150L150,50');
  });
});

describe('the keyframe rows', () => {
  it('list the five properties under an open video track, and nothing for a closed one', () => {
    const timeline = newTimeline();
    const track = timeline.video.find((entry) => entry.clips.length > 0)!;
    const closed = timelineRows(timeline);
    expect(closed.some((row) => row.kind === 'keys')).toBe(false);
    const rows = timelineRows(timeline, new Set([track.id]));
    const keyRows = rows.filter((row) => row.kind === 'keys');
    expect(keyRows.map((row) => row.property)).toEqual(CLIP_PROPERTIES.map((entry) => entry.id));
    // They follow their track.
    const at = rows.findIndex((row) => row.kind === 'track' && row.track.id === track.id);
    expect(rows[at + 1]!.kind).toBe('keys');
  });

  it('give a group with keys one thin row, and its properties when it is open', () => {
    const state = newState(project());
    const group = state.timeline.groups.find((entry) => entry.kind === 'video')!;
    expect(
      timelineRows(state.timeline).some((row) => row.kind === 'keys' && row.of.kind === 'group'),
    ).toBe(false);
    state.edit({
      op: 'groupKeyframe',
      group: group.id,
      property: 'opacity',
      action: { kind: 'add', at: 1000 },
    });
    const thin = timelineRows(state.timeline).filter((row) => row.kind === 'keys');
    expect(thin).toHaveLength(1);
    expect(thin[0]!.property).toBeNull();
    const open = timelineRows(state.timeline, new Set([group.id])).filter(
      (row) => row.kind === 'keys',
    );
    expect(open.map((row) => row.property)).toEqual(['position', 'scale', 'rotation', 'opacity']);
  });
});

describe('the time of a keyframe', () => {
  it('counts from the clip for a clip and from the start of the video for a group', () => {
    const state = newState(project());
    const clip = firstClip(state.timeline);
    const owner: KeyOwner = { kind: 'clip', id: clip.id };
    expect(keyBase(state.timeline, owner)).toBe(clip.start);
    const group = state.timeline.groups.find((entry) => entry.kind === 'video')!;
    expect(keyBase(state.timeline, { kind: 'group', id: group.id })).toBe(0);
    // A drag past the clip stays at its edge; a group's within the video.
    expect(keyTimeFor(state.timeline, owner, clip.start - 5000, FRAME)).toBe(0);
    expect(keyTimeFor(state.timeline, owner, clip.start + 400, FRAME)).toBeCloseTo(400, 6);
    expect(keyTimeFor(state.timeline, { kind: 'group', id: group.id }, -10, FRAME)).toBe(0);
  });

  it('keeps a key added past a clip that ends between frames on the last frame inside it', () => {
    // At 1.4× the play's clip is 428.57 frames long: its end is not on the grid.
    const facts = { ...FACTS, play: { ...FACTS.play, clockRate: 1.4 } };
    const layout = defaultLayout();
    const state = newState({ ...project(), layout, timeline: newTimeline(layout, facts) }, facts);
    const clip = clips(state.timeline).find((entry) => entry.kind === 'playfield')!;
    const owner: KeyOwner = { kind: 'clip', id: clip.id };
    const end = keySpan(state.timeline, owner).end;
    expect(Math.abs(end / FRAME - Math.round(end / FRAME))).toBeGreaterThan(0.1);
    // Past the end, and at the end itself (which the edit would round past it).
    for (const time of [end + 5000, end]) {
      const added = addKey(state, owner, 'scale', time, FRAME);
      expect(added).not.toBeNull();
      const key = animatedOf(state.timeline, owner, 'scale')!.keys.at(-1)!;
      expect(clip.start + key.at).toBeLessThanOrEqual(end + 1e-6);
      expect(clip.start + key.at).toBeGreaterThan(end - FRAME - 1e-6);
      deleteKeys(state, added!);
    }
  });

  it('moves a clip’s keyframes with the clip but not a group’s with its unit', () => {
    const state = newState(project());
    const clip = firstClip(state.timeline);
    const owner: KeyOwner = { kind: 'clip', id: clip.id };
    const at = clip.start + 500;
    expect(addKey(state, owner, 'opacity', at, FRAME)).not.toBeNull();
    const group = state.timeline.groups.find(
      (entry): entry is Extract<Group, { kind: 'video' }> =>
        entry.kind === 'video' &&
        state.timeline.video.some((t) => t.group === entry.id && t.clips.length > 0),
    )!;
    const member = state.timeline.video.find((t) => t.group === group.id && t.clips.length > 0)!;
    const groupOwner: KeyOwner = { kind: 'group', id: group.id };
    expect(addKey(state, groupOwner, 'opacity', 2000, FRAME)).not.toBeNull();
    const keyOfClip = () => animatedOf(state.timeline, owner, 'opacity')!.keys[0]!;
    const keyOfGroup = () => animatedOf(state.timeline, groupOwner, 'opacity')!.keys[0]!;
    const clipBefore = keyTime(state.timeline, owner, keyOfClip());
    const groupBefore = keyTime(state.timeline, groupOwner, keyOfGroup());
    expect(groupBefore).toBeCloseTo(2000, 6);
    // Move the clip: its key goes along; the group's key (video time) stays.
    expect(state.edit({ op: 'move', clips: [clip.id], delta: 1000, alone: false }).ok).toBe(true);
    expect(keyTime(state.timeline, owner, keyOfClip())).toBeCloseTo(clipBefore + 1000, 6);
    // Move the group's unit: its adjustment keyframes stay where they are in video time.
    const unitClips = member.clips.map((c) => c.id);
    expect(state.edit({ op: 'move', clips: unitClips, delta: 500, alone: false }).ok).toBe(true);
    expect(keyTime(state.timeline, groupOwner, keyOfGroup())).toBeCloseTo(groupBefore, 6);
  });
});

function host(
  state: ReturnType<typeof newState>,
  pxPerMs = 0.1,
  options: { snapping?: boolean; counts?: { markers: number } } = {},
): PointerHost {
  return {
    state,
    frameMs: () => FRAME,
    facts: () => FACTS,
    pxPerMs: () => pxPerMs,
    snapping: () => options.snapping ?? false,
    playhead: () => 0,
    markers: () => {
      if (options.counts) options.counts.markers++;
      return [];
    },
    timeAt: (x) => x / pxPerMs,
    laneAt: () => null,
    guide: () => undefined,
  };
}
const at = (clientX: number) => ({ clientX, clientY: 0, shiftKey: false }) as PointerEvent;

describe('adding, dragging and deleting keyframes', () => {
  function setUp() {
    const state = newState(project());
    const clip = firstClip(state.timeline);
    const owner: KeyOwner = { kind: 'clip', id: clip.id };
    return { state, clip, owner };
  }

  it('adds a key with the current value and selects it; the toggle deletes it again', () => {
    const { state, clip, owner } = setUp();
    const track = state.timeline.video.find((t) => t.clips.some((c) => c.id === clip.id))!;
    const of = { kind: 'track', track } as const;
    const time = clip.start + 250;
    const staticOpacity = animatedOf(state.timeline, owner, 'opacity')!.value;
    const added = toggleKey(state, of, 'opacity', time, FRAME);
    expect(added).not.toBeNull();
    const keys = animatedOf(state.timeline, owner, 'opacity')!.keys;
    expect(keys).toHaveLength(1);
    expect(keys[0]!.value).toEqual(staticOpacity);
    expect(keys[0]!.at).toBeCloseTo(250, 6);
    expect(keys[0]!.curve).toEqual([0, 0, 1, 1]);
    expect(state.undoLabel).toContain('Add opacity keyframe');
    // At the same time again: deleted, and its value is the property's again.
    expect(toggleKey(state, of, 'opacity', time, FRAME)).toBeNull();
    expect(animatedOf(state.timeline, owner, 'opacity')!.keys).toHaveLength(0);
    expect(animatedOf(state.timeline, owner, 'opacity')!.value).toEqual(staticOpacity);
  });

  it('says where the playhead has to be when it is on no clip of the track', () => {
    const { state, clip } = setUp();
    const track = state.timeline.video.find((t) => t.clips.some((c) => c.id === clip.id))!;
    const end = track.clips.at(-1)!.start + 600_000;
    expect(toggleKey(state, { kind: 'track', track }, 'scale', end, FRAME)).toBeNull();
    expect(state.status).toBe('Move the playhead onto a clip of this track');
  });

  it('drags a key along the frame grid as one step, and refuses a frame that is taken', () => {
    const { state, clip, owner } = setUp();
    const first = addKey(state, owner, 'scale', clip.start + 200, FRAME)!;
    expect(addKey(state, owner, 'scale', clip.start + 1000, FRAME)).not.toBeNull();
    const steps = () => state.undoLabel;
    const before = steps();
    const drag = keyDrag(host(state), at((clip.start + 200) * 0.1), first);
    // 0.1 px per ms: the pointer at 460 px is 4600 ms in video time, kept inside the clip.
    drag.move(at((clip.start + 200) * 0.1 + 20));
    drag.move(at((clip.start + 600) * 0.1));
    expect(state.dragging).toBe(true);
    const moved = animatedOf(state.timeline, owner, 'scale')!.keys.find(
      (key) => key.id === first.refs[0]!.key,
    )!;
    expect(moved.at / FRAME).toBeCloseTo(Math.round(moved.at / FRAME), 6);
    expect(moved.at).toBeCloseTo(600, -1);
    // Onto the other key's frame: refused, the last accepted place stays.
    drag.move(at((clip.start + 1000) * 0.1));
    expect(state.status).toContain('already a keyframe');
    expect(
      animatedOf(state.timeline, owner, 'scale')!.keys.find((key) => key.id === first.refs[0]!.key)!
        .at,
    ).toBeCloseTo(moved.at, 6);
    expect(drag.finish(at(0))).toBe(true);
    expect(state.dragging).toBe(false);
    expect(steps()).not.toBe(before);
    expect(state.undoLabel).toContain('Move scale keyframe');
    state.undo();
    expect(animatedOf(state.timeline, owner, 'scale')!.keys[0]!.at).toBeCloseTo(200, 6);
  });

  it('does not snap onto another key of its property (the edit would refuse the frame), and builds the targets once', () => {
    const { state, clip, owner } = setUp();
    const first = addKey(state, owner, 'scale', clip.start + 200, FRAME)!;
    // Away from the ends of the first clip's transition (1 s in), which are targets too.
    const other = addKey(state, owner, 'scale', clip.start + 1300, FRAME)!;
    const counts = { markers: 0 };
    const drag = keyDrag(
      host(state, 0.1, { snapping: true, counts }),
      at((clip.start + 200) * 0.1),
      first,
    );
    // Two pixels (20 ms) before the other key: inside the snap distance of it.
    drag.move(at((clip.start + 200) * 0.1 + 20));
    drag.move(at((clip.start + 1280) * 0.1));
    drag.move(at((clip.start + 1285) * 0.1));
    expect(state.status ?? '').not.toContain('already a keyframe');
    expect(counts.markers).toBe(1);
    const keys = animatedOf(state.timeline, owner, 'scale')!.keys;
    const moved = keys.find((key) => key.id === first.refs[0]!.key)!;
    const stay = keys.find((key) => key.id === other.refs[0]!.key)!;
    expect(moved.at).toBeLessThan(stay.at - FRAME / 2);
    expect(drag.finish(at(0))).toBe(true);
  });

  it('commits nothing when the drag ends where it began', () => {
    const { state, clip, owner } = setUp();
    const selection = addKey(state, owner, 'rotation', clip.start + 200, FRAME)!;
    const label = state.undoLabel;
    const drag = keyDrag(host(state), at(500), selection);
    drag.move(at(560));
    expect(state.dragging).toBe(true);
    drag.move(at((clip.start + 200) * 0.1));
    expect(state.dragging).toBe(false);
    expect(drag.finish(at(0))).toBe(false);
    expect(state.undoLabel).toBe(label);
  });

  it('leaves the value of the last key it deletes as the property’s value', () => {
    const { state, clip, owner } = setUp();
    const added = addKey(state, owner, 'opacity', clip.start + 300, FRAME)!;
    const ref = added.refs[0]!;
    // The default value would hide a value that was not kept: set another one on the key.
    state.edit(keyEdit(owner, 'opacity', { kind: 'setValue', key: ref.key, value: 0.4 }));
    expect(animatedOf(state.timeline, owner, 'opacity')!.value).toBe(1);
    deleteKeys(state, added);
    const after = animatedOf(state.timeline, owner, 'opacity')!;
    expect(after.keys).toHaveLength(0);
    expect(after.value).toBe(0.4);
  });

  it('has no curve to edit only when every key of a thin-row selection is the last of its property', () => {
    const state = newState(project());
    const group = state.timeline.groups.find((entry) => entry.kind === 'video')!;
    const owner: KeyOwner = { kind: 'group', id: group.id };
    const opacity1 = addKey(state, owner, 'opacity', 1000, FRAME)!;
    const opacity2 = addKey(state, owner, 'opacity', 3000, FRAME)!;
    const scale = addKey(state, owner, 'scale', 3000, FRAME)!;
    // At 3000: the last key of both properties. With the opacity key at 1000: not all are last.
    expect(isLastSelection(state.timeline, { refs: [...opacity2.refs, ...scale.refs] })).toBe(true);
    expect(isLastSelection(state.timeline, { refs: [...opacity1.refs, ...scale.refs] })).toBe(
      false,
    );
    expect(isLastSelection(state.timeline, { refs: [...scale.refs, ...opacity1.refs] })).toBe(
      false,
    );
  });

  it('shapes the curve of a key as one step, and deletes the selected key', () => {
    const { state, clip, owner } = setUp();
    const a = addKey(state, owner, 'position', clip.start + 200, FRAME)!;
    addKey(state, owner, 'position', clip.start + 900, FRAME);
    expect(isLastKey(state.timeline, a.refs[0]!)).toBe(false);
    setCurve(state, a, [0.32, 0, 0.67, 0], false);
    expect(animatedOf(state.timeline, owner, 'position')!.keys[0]!.curve).toEqual([
      0.32, 0, 0.67, 0,
    ]);
    setCurve(state, a, 'hold', false);
    expect(animatedOf(state.timeline, owner, 'position')!.keys[0]!.curve).toBe('hold');
    expect(state.undoLabel).toContain('curve');
    deleteKeys(state, a);
    expect(animatedOf(state.timeline, owner, 'position')!.keys).toHaveLength(1);
    expect(
      isLastKey(state.timeline, {
        owner,
        property: 'position',
        key: animatedOf(state.timeline, owner, 'position')!.keys[0]!.id,
      }),
    ).toBe(true);
  });

  it('moves the keys of a group’s thin row at one instant together, in one step', () => {
    const state = newState(project());
    const group = state.timeline.groups.find((entry) => entry.kind === 'video')!;
    const owner: KeyOwner = { kind: 'group', id: group.id };
    const opacity = addKey(state, owner, 'opacity', 1000, FRAME)!;
    const scale = addKey(state, owner, 'scale', 1000, FRAME)!;
    const together = { refs: [...opacity.refs, ...scale.refs] };
    const drag = keyDrag(host(state), at(100), together);
    drag.move(at(150));
    drag.move(at(300));
    expect(drag.finish(at(300))).toBe(true);
    for (const property of ['opacity', 'scale'] as const) {
      expect(animatedOf(state.timeline, owner, property)!.keys[0]!.at).toBeCloseTo(3000, -1);
    }
    expect(state.undoLabel).toContain('keyframe');
    state.undo();
    for (const property of ['opacity', 'scale'] as const) {
      expect(animatedOf(state.timeline, owner, property)!.keys[0]!.at).toBeCloseTo(1000, 6);
    }
  });
});

describe('snapping to keyframes', () => {
  it('lists a clip’s keys (from its start) and a group’s keys (in video time), but not the ones dragged or those of clips that move', () => {
    const state = newState(project());
    const clip = firstClip(state.timeline);
    const clipOwner: KeyOwner = { kind: 'clip', id: clip.id };
    const group = state.timeline.groups.find((entry) => entry.kind === 'video')!;
    const groupOwner: KeyOwner = { kind: 'group', id: group.id };
    const a = addKey(state, clipOwner, 'opacity', clip.start + 500, FRAME)!;
    const b = addKey(state, groupOwner, 'scale', 3000, FRAME)!;
    const sources = {
      timeline: state.timeline,
      facts: FACTS,
      frameMs: FRAME,
      playhead: 0,
      markers: [],
      inOut: { in: null, out: null },
      loudness: null,
      exclude: new Set<string>(),
    };
    const keys = (extra: Partial<typeof sources & { skipKeys: ReadonlySet<string> }> = {}) =>
      snapTargets({ ...sources, ...extra })
        .filter((target) => target.what === 'key')
        .map((target) => target.at)
        .sort((x, y) => x - y);
    const clipAt = keyTime(
      state.timeline,
      clipOwner,
      animatedOf(state.timeline, clipOwner, 'opacity')!.keys[0]!,
    );
    expect(keys()).toEqual(
      [clipAt, 3000].sort((x, y) => x - y).map((value) => expect.closeTo(value, 6)),
    );
    // The key being dragged is no target of its own drag.
    const skip = new Set([keyId(group.id, 'scale', b.refs[0]!.key)]);
    expect(keys({ skipKeys: skip })).toHaveLength(1);
    // A clip that moves takes its keys along: they are no targets.
    expect(keys({ exclude: new Set([clip.id]) })).toHaveLength(1);
    expect(a.refs[0]!.owner).toEqual(clipOwner);
  });
});
