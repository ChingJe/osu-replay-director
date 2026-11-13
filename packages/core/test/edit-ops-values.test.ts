import { describe, expect, it } from 'vitest';
import type {
  AudioGroup,
  EditTimeline,
  ElementClip,
  FailClip,
  GameplayAudioClip,
  MediaAudioClip,
  VideoGroup,
} from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { fail, videoGroup } from './edit-fixtures.ts';
import { clipOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

const LINEAR = [0, 0, 1, 1] as [number, number, number, number];

function locked(timeline: EditTimeline, trackId: string): EditTimeline {
  const copy = structuredClone(timeline);
  [...copy.video, ...copy.audio].find((track) => track.id === trackId)!.locked = true;
  return copy;
}

/** The scenario with keys on `e1`'s opacity: 0 at 0 ms and 1 at 2000 ms of the clip. */
function keyed(): EditTimeline {
  const base = scenario();
  (base.video[1]!.clips[0] as ElementClip).transform.opacity = {
    value: 1,
    keys: [
      { id: 'k1', at: 0, value: 0, curve: LINEAR },
      { id: 'k2', at: 2000, value: 1, curve: LINEAR },
    ],
  };
  return base;
}

const opacityOf = (timeline: EditTimeline, id = 'e1') =>
  (clipOf(timeline, id) as ElementClip).transform.opacity;

const prop = (patch: Partial<Extract<TimelineEdit, { op: 'setProperty' }>>): TimelineEdit => ({
  op: 'setProperty',
  clip: 'e1',
  property: 'opacity',
  at: null,
  value: 0.5,
  ...patch,
});

const key = (
  action: Extract<TimelineEdit, { op: 'keyframe' }>['action'],
  property = 'opacity',
): TimelineEdit => ({ op: 'keyframe', clip: 'e1', property, action }) as TimelineEdit;

describe('set a clip property', () => {
  it('sets the static value of a property without keys', () => {
    const result = ok(scenario(), prop({}));
    expect(opacityOf(result.timeline)).toEqual({ value: 0.5, keys: [] });
    expect(result.label).toBe('Set opacity of ‘text’');
    const moved = ok(scenario(), prop({ property: 'position', value: [10, -20] }));
    expect((clipOf(moved.timeline, 'e1') as ElementClip).transform.position.value).toEqual([
      10, -20,
    ]);
    const cropped = ok(scenario(), prop({ property: 'crop', value: [0.1, 0, 0.1, 0] }));
    expect((clipOf(cropped.timeline, 'e1') as ElementClip).transform.crop.value).toEqual([
      0.1, 0, 0.1, 0,
    ]);
  });

  it('sets a keyframe at the time when the property has keys: changes the one there or adds one', () => {
    const added = ok(keyed(), prop({ at: 6000, value: 0.3 }));
    expect(opacityOf(added.timeline).keys.map((k) => [k.at, k.value])).toEqual([
      [0, 0],
      [1000, 0.3],
      [2000, 1],
    ]);
    const changed = ok(keyed(), prop({ at: 5000, value: 0.9 }));
    expect(opacityOf(changed.timeline).keys.map((k) => [k.at, k.value])).toEqual([
      [0, 0.9],
      [2000, 1],
    ]);
  });

  it('refuses an animated property without a time, or off the clip', () => {
    expect(refused(keyed(), prop({ at: null }))).toContain('has keyframes');
    expect(refused(keyed(), prop({ at: 9000 }))).toBe(
      'Move the playhead onto ‘text’ to change its animated opacity',
    );
  });

  it('refuses values out of range, a sound, and a locked track', () => {
    expect(refused(scenario(), prop({ value: 2 }))).toContain('Not a valid opacity');
    expect(refused(scenario(), prop({ property: 'scale', value: 0 }))).toContain(
      'Not a valid scale',
    );
    expect(refused(scenario(), prop({ property: 'position', value: [1] }))).toContain(
      'Not a valid position',
    );
    expect(refused(scenario(), prop({ property: 'crop', value: [0.6, 0, 0.6, 0] }))).toContain(
      'Not a valid crop',
    );
    expect(refused(scenario(), prop({ property: 'rotation', value: 'x' }))).toContain(
      'Not a valid rotation',
    );
    expect(refused(scenario(), prop({ clip: 'm1' }))).toContain('has no opacity to set');
    expect(refused(locked(scenario(), 'over'), prop({}))).toBe('V2 is locked');
  });
});

describe('keyframes', () => {
  it('adds a key with the value the property has there, on the frame grid', () => {
    const result = ok(keyed(), key({ kind: 'add', at: 1010 }));
    expect(opacityOf(result.timeline).keys.map((k) => [k.at, k.value])).toEqual([
      [0, 0],
      [1020, 0.51],
      [2000, 1],
    ]);
    expect(result.label).toBe('Add opacity keyframe of ‘text’');
    const first = ok(scenario(), key({ kind: 'add', at: 500 }));
    expect(opacityOf(first.timeline).keys).toEqual([
      { id: 'k1', at: 500, value: 1, curve: LINEAR },
    ]);
  });

  it('adds a key outside the clip (kept for when the clip is stretched back)', () => {
    const result = ok(keyed(), key({ kind: 'add', at: -1000 }));
    expect(opacityOf(result.timeline).keys[0]).toMatchObject({ at: -1000, value: 0 });
  });

  it('removes a key; removing the last leaves its value', () => {
    const one = ok(keyed(), key({ kind: 'remove', key: 'k1' })).timeline;
    expect(opacityOf(one).keys).toHaveLength(1);
    const none = ok(one, key({ kind: 'remove', key: 'k2' }));
    expect(opacityOf(none.timeline)).toEqual({ value: 1, keys: [] });
    expect(none.label).toBe('Delete opacity keyframe of ‘text’');
  });

  it('moves a key, also past another, keeping the keys sorted', () => {
    const result = ok(keyed(), key({ kind: 'move', key: 'k1', at: 3000 }));
    expect(opacityOf(result.timeline).keys.map((k) => k.id)).toEqual(['k2', 'k1']);
  });

  it('sets a key’s value and curve', () => {
    const value = ok(keyed(), key({ kind: 'setValue', key: 'k1', value: 0.25 }));
    expect(opacityOf(value.timeline).keys[0]!.value).toBe(0.25);
    const curve = ok(keyed(), key({ kind: 'setCurve', key: 'k1', curve: 'hold' }));
    expect(opacityOf(curve.timeline).keys[0]!.curve).toBe('hold');
    const bezier = ok(keyed(), key({ kind: 'setCurve', key: 'k1', curve: [0.65, 0, 0.35, 1] }));
    expect(opacityOf(bezier.timeline).keys[0]!.curve).toEqual([0.65, 0, 0.35, 1]);
  });

  it('refuses a key on the same frame, an unknown key, bad values and curves, a sound, a locked track', () => {
    expect(refused(keyed(), key({ kind: 'add', at: 2000 }))).toContain('already a keyframe');
    expect(refused(keyed(), key({ kind: 'move', key: 'k1', at: 2000 }))).toContain(
      'already a keyframe',
    );
    expect(refused(keyed(), key({ kind: 'remove', key: 'nope' }))).toContain('no keyframe nope');
    expect(refused(keyed(), key({ kind: 'setValue', key: 'k1', value: 3 }))).toContain(
      'Not a valid opacity',
    );
    expect(refused(keyed(), key({ kind: 'setCurve', key: 'k1', curve: [2, 0, 0, 0] }))).toContain(
      'Not a valid curve',
    );
    expect(
      refused(scenario(), { ...key({ kind: 'add', at: 0 }), clip: 'm1' } as TimelineEdit),
    ).toContain('has no opacity');
    expect(refused(locked(keyed(), 'over'), key({ kind: 'add', at: 100 }))).toBe('V2 is locked');
  });

  it('refuses beyond the limit of keys of one property', () => {
    let base = scenario();
    for (let n = 0; n < 500; n++) base = ok(base, key({ kind: 'add', at: n * 20 - 5000 })).timeline;
    expect(refused(base, key({ kind: 'add', at: 5000 }))).toContain('at most 500 keyframes');
  });
});

describe('group adjustments', () => {
  function withGroups(): EditTimeline {
    const base = scenario();
    base.groups = [
      videoGroup('cam-group', { name: 'Cam' }),
      {
        id: 'voices',
        kind: 'audio',
        name: 'Voices',
        collapsed: false,
        locked: false,
        muted: false,
        adjust: { volumeDb: { value: 0, keys: [] } },
      } as AudioGroup,
    ];
    base.video[1]!.group = 'cam-group';
    base.video[2]!.group = 'cam-group';
    base.audio[0]!.group = 'voices';
    base.audio[1]!.group = 'voices';
    return base;
  }
  const adjust = (timeline: EditTimeline) => (timeline.groups[0] as VideoGroup).adjust;

  it('sets a value, or a key in video time when the property has keys', () => {
    const base = withGroups();
    const result = ok(base, {
      op: 'setGroupProperty',
      group: 'cam-group',
      property: 'scale',
      at: null,
      value: 1.5,
    });
    expect(adjust(result.timeline).scale).toEqual({ value: 1.5, keys: [] });
    expect(result.label).toBe('Set scale of ‘Cam’');
    const keyedGroup = ok(base, {
      op: 'groupKeyframe',
      group: 'cam-group',
      property: 'opacity',
      action: { kind: 'add', at: 4000 },
    });
    expect(adjust(keyedGroup.timeline).opacity.keys).toEqual([
      { id: 'k1', at: 4000, value: 1, curve: LINEAR },
    ]);
    const at = ok(keyedGroup.timeline, {
      op: 'setGroupProperty',
      group: 'cam-group',
      property: 'opacity',
      at: 9000,
      value: 0.2,
    });
    expect(adjust(at.timeline).opacity.keys.map((k) => [k.at, k.value])).toEqual([
      [4000, 1],
      [9000, 0.2],
    ]);
  });

  it('sets an audio group’s volume and its keyframes', () => {
    const base = withGroups();
    const result = ok(base, {
      op: 'setGroupProperty',
      group: 'voices',
      property: 'volumeDb',
      at: null,
      value: -6,
    });
    expect((result.timeline.groups[1] as AudioGroup).adjust.volumeDb.value).toBe(-6);
    const added = ok(base, {
      op: 'groupKeyframe',
      group: 'voices',
      property: 'volumeDb',
      action: { kind: 'add', at: 1000 },
    });
    expect((added.timeline.groups[1] as AudioGroup).adjust.volumeDb.keys).toHaveLength(1);
    expect(added.label).toBe('Add volume keyframe of ‘Voices’');
  });

  it('removes and moves group keys like clip keys', () => {
    const one = ok(withGroups(), {
      op: 'groupKeyframe',
      group: 'cam-group',
      property: 'rotation',
      action: { kind: 'add', at: 0 },
    }).timeline;
    const moved = ok(one, {
      op: 'groupKeyframe',
      group: 'cam-group',
      property: 'rotation',
      action: { kind: 'move', key: 'k1', at: 2000 },
    });
    expect(adjust(moved.timeline).rotation.keys[0]!.at).toBe(2000);
    const removed = ok(moved.timeline, {
      op: 'groupKeyframe',
      group: 'cam-group',
      property: 'rotation',
      action: { kind: 'remove', key: 'k1' },
    });
    expect(adjust(removed.timeline).rotation).toEqual({ value: 0, keys: [] });
  });

  it('refuses a property the group’s kind does not have, bad values, and an animated property without a time', () => {
    const base = withGroups();
    expect(
      refused(base, {
        op: 'setGroupProperty',
        group: 'cam-group',
        property: 'volumeDb',
        at: null,
        value: 0,
      }),
    ).toContain('has no volume');
    expect(
      refused(base, {
        op: 'setGroupProperty',
        group: 'voices',
        property: 'opacity',
        at: null,
        value: 0,
      }),
    ).toContain('has no opacity');
    expect(
      refused(base, {
        op: 'setGroupProperty',
        group: 'cam-group',
        property: 'opacity',
        at: null,
        value: 2,
      }),
    ).toContain('Not a valid opacity');
    expect(
      refused(base, {
        op: 'setGroupProperty',
        group: 'voices',
        property: 'volumeDb',
        at: null,
        value: 20,
      }),
    ).toContain('Not a valid volume');
    const animated = ok(base, {
      op: 'groupKeyframe',
      group: 'cam-group',
      property: 'scale',
      action: { kind: 'add', at: 0 },
    }).timeline;
    expect(
      refused(animated, {
        op: 'setGroupProperty',
        group: 'cam-group',
        property: 'scale',
        at: null,
        value: 2,
      }),
    ).toContain('has keyframes');
    expect(
      refused(base, {
        op: 'setGroupProperty',
        group: 'nope',
        property: 'scale',
        at: null,
        value: 2,
      }),
    ).toContain('no group');
  });
});

describe('volume line', () => {
  const point = (
    clip: string,
    action: Extract<TimelineEdit, { op: 'volumePoint' }>['action'],
  ): TimelineEdit => ({
    op: 'volumePoint',
    clip,
    action,
  });

  it('adds, moves and removes points, keeping them sorted', () => {
    let result = ok(scenario(), point('m1', { kind: 'add', at: 3000, db: -6 }));
    result = ok(result.timeline, point('m1', { kind: 'add', at: 1000, db: 0 }));
    const sound = () => clipOf(result.timeline, 'm1') as MediaAudioClip;
    expect(sound().volume).toEqual([
      { id: 'p2', at: 1000, db: 0 },
      { id: 'p1', at: 3000, db: -6 },
    ]);
    result = ok(result.timeline, point('m1', { kind: 'move', point: 'p2', at: 5000, db: -3 }));
    expect(sound().volume.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(result.label).toBe('Move volume point of ‘Video sound’');
    result = ok(result.timeline, point('m1', { kind: 'remove', point: 'p1' }));
    expect(sound().volume).toEqual([{ id: 'p2', at: 5000, db: -3 }]);
  });

  it('refuses a point on the same time, bad values, an unknown point, a picture, a locked track', () => {
    const base = ok(scenario(), point('m1', { kind: 'add', at: 1000, db: 0 })).timeline;
    expect(refused(base, point('m1', { kind: 'add', at: 1000, db: -1 }))).toContain(
      'already a volume point',
    );
    expect(refused(base, point('m1', { kind: 'add', at: 2000, db: 30 }))).toContain(
      'holds -60 to 24 dB',
    );
    expect(refused(base, point('m1', { kind: 'add', at: Number.NaN, db: 0 }))).toContain(
      'needs a time',
    );
    expect(refused(base, point('m1', { kind: 'remove', point: 'nope' }))).toContain(
      'no volume point',
    );
    expect(refused(base, point('e1', { kind: 'add', at: 0, db: 0 }))).toContain(
      'has no volume line',
    );
    expect(refused(locked(base, 'voice'), point('m1', { kind: 'add', at: 0, db: 0 }))).toBe(
      'A2 is locked',
    );
    const moved = ok(base, point('m1', { kind: 'add', at: 2000, db: 0 })).timeline;
    expect(refused(moved, point('m1', { kind: 'move', point: 'p1', at: 2000, db: 0 }))).toContain(
      'already a volume point',
    );
  });

  it('refuses beyond 500 points', () => {
    let base = scenario();
    for (let n = 0; n < 500; n++)
      base = ok(base, point('m1', { kind: 'add', at: n * 10, db: 0 })).timeline;
    expect(refused(base, point('m1', { kind: 'add', at: 9999, db: 0 }))).toContain('at most 500');
  });
});

describe('clip fields', () => {
  const patch = (clip: string, fields: object, alone = false): TimelineEdit =>
    ({ op: 'setClip', clip, patch: fields, alone }) as TimelineEdit;

  it('sets the gain, the fades and the stems of a sound', () => {
    expect(
      (clipOf(ok(scenario(), patch('m1', { gainDb: -6 })).timeline, 'm1') as MediaAudioClip).gainDb,
    ).toBe(-6);
    const faded = ok(scenario(), patch('m1', { fadeInMs: 500 }));
    expect((clipOf(faded.timeline, 'm1') as MediaAudioClip).fadeInMs).toBe(500);
    const stems = { musicDb: -3, hitsoundsDb: 0, effectsDb: 2 };
    const set = ok(scenario(), patch('pa1', { stems }));
    expect((clipOf(set.timeline, 'pa1') as GameplayAudioClip).stems).toEqual(stems);
    expect(ok(scenario(), patch('m1', { loop: true })).label).toBe('Set loop of ‘Video sound’');
  });

  it('sets a failure effect’s style, a clip’s name (or none)', () => {
    const base = scenario();
    base.video[0]!.clips.push(fail('f1', 50_000));
    expect(
      (clipOf(ok(base, patch('f1', { style: 'classic' })).timeline, 'f1') as FailClip).style,
    ).toBe('classic');
    const named = ok(scenario(), patch('e1', { name: 'Title' })).timeline;
    expect(ok(named, patch('e1', { name: null })).timeline.video[1]!.clips[0]!.name).toBeNull();
  });

  it('switches an element that can read the replay between the replay and its result', () => {
    // e1 (a text) starts at video 5000, where the first playfield clip shows beatmap 6000.
    const replay = ok(scenario(), patch('e1', { source: 'replay' }));
    expect((clipOf(replay.timeline, 'e1') as ElementClip).replay).toEqual({ inPoint: 6000 });
    expect(replay.label).toBe('Show the replay in ‘text’');
    const result = ok(replay.timeline, patch('e1', { source: 'result' }));
    expect((clipOf(result.timeline, 'e1') as ElementClip).replay).toBeNull();
    // Where no playfield is, from the start of the replay.
    const apart = scenario();
    (clipOf(apart, 'e2') as ElementClip).start = 46_000;
    const free = ok(apart, patch('e2', { source: 'replay' }));
    expect((clipOf(free.timeline, 'e2') as ElementClip).replay).toEqual({ inPoint: 1000 });
  });

  it('refuses a source for an element that reads nothing of the replay, and one longer than it', () => {
    expect(refused(scenario(), patch('v1', { source: 'replay' }))).toContain(
      'not an element that reads the replay',
    );
    const base = scenario();
    base.playExtent = { start: 1000, end: 2000 };
    expect(refused(base, patch('e1', { source: 'replay' }))).toContain('longer than the replay');
  });

  it('refuses fields that do not fit the clip, bad values and an empty patch', () => {
    expect(refused(scenario(), patch('e1', { gainDb: 1 }))).toContain('not an audio clip');
    expect(refused(scenario(), patch('m1', { source: 'result' }))).toContain(
      'not an element that reads the replay',
    );
    expect(refused(scenario(), patch('m1', { style: 'classic' }))).toContain(
      'not a failure effect',
    );
    expect(refused(scenario(), patch('e1', { loop: true }))).toContain('not a sound file');
    expect(
      refused(scenario(), patch('e1', { stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 } })),
    ).toContain('not game audio');
    expect(refused(scenario(), patch('m1', { gainDb: 30 }))).toContain('Not a valid gain');
    expect(refused(scenario(), patch('m1', { fadeInMs: 9000 }))).toContain('Not a valid fade in');
    expect(refused(scenario(), patch('e1', { source: 'nothing' as 'replay' }))).toContain(
      'Not a valid source',
    );
    expect(refused(scenario(), patch('e1', { name: 'x'.repeat(81) }))).toContain(
      'Not a valid name',
    );
    expect(refused(scenario(), patch('e1', {}))).toBe('Nothing to change');
    expect(refused(locked(scenario(), 'over'), patch('e1', { name: 'T' }))).toBe('V2 is locked');
  });

  it('refuses fades that together are longer than the clip', () => {
    const faded = ok(scenario(), patch('m1', { fadeInMs: 6000 })).timeline;
    expect(refused(faded, patch('m1', { fadeOutMs: 3000 }))).toContain('together');
  });
});

describe('drag on the monitor', () => {
  const drag = (
    clips: string[],
    drag: Extract<TimelineEdit, { op: 'monitorDrag' }>['drag'],
    at = 6000,
  ): TimelineEdit => ({
    op: 'monitorDrag',
    clips,
    at,
    drag,
  });
  const positionOf = (timeline: EditTimeline, id: string) =>
    (clipOf(timeline, id) as ElementClip).transform.position;

  it('moves the picture of clips by what the pointer moved', () => {
    const result = ok(scenario(), drag(['e1', 'g1'], { kind: 'move', delta: [30, -10] }, 6000));
    expect(positionOf(result.timeline, 'e1').value).toEqual([30, -10]);
    expect(positionOf(result.timeline, 'g1').value).toEqual([30, -10]);
    expect(result.label).toBe('Move 2 clips on the picture');
  });

  it('moves a keyed position by a key at the time', () => {
    const base = scenario();
    (base.video[1]!.clips[0] as ElementClip).transform.position = {
      value: [0, 0],
      keys: [{ id: 'k1', at: 0, value: [0, 0], curve: LINEAR }],
    };
    const result = ok(base, drag(['e1'], { kind: 'move', delta: [5, 5] }, 6000));
    expect(positionOf(result.timeline, 'e1').keys.map((k) => [k.at, k.value])).toEqual([
      [0, [0, 0]],
      [1000, [5, 5]],
    ]);
  });

  it('scales about an anchor: the centre goes to anchor + factor × (centre − anchor)', () => {
    const result = ok(scenario(), drag(['e1'], { kind: 'scale', factor: 2, anchor: [0, 0] }, 6000));
    const clip = clipOf(result.timeline, 'e1') as ElementClip;
    expect(clip.transform.scale.value).toBe(2);
    // The box is at (100, 100, 320 × 180): its centre (260, 190) goes to (520, 380).
    expect(clip.transform.position.value).toEqual([260, 190]);
  });

  it('leaves clips on locked tracks, and refuses when all are', () => {
    const base = locked(scenario(), 'over');
    const result = ok(base, drag(['e1', 'g1'], { kind: 'move', delta: [1, 1] }, 6000));
    expect(result.select).toEqual(['g1']);
    expect(positionOf(result.timeline, 'e1').value).toEqual([0, 0]);
    expect(refused(base, drag(['e1'], { kind: 'move', delta: [1, 1] }, 6000))).toContain(
      'locked track',
    );
  });

  it('refuses a time off the clip, and a scale out of range', () => {
    expect(refused(scenario(), drag(['e1'], { kind: 'move', delta: [1, 1] }, 9000))).toContain(
      'playhead onto',
    );
    expect(
      refused(scenario(), drag(['e1'], { kind: 'scale', factor: 100, anchor: [0, 0] })),
    ).toContain('out of range');
    expect(refused(scenario(), drag(['m1'], { kind: 'move', delta: [1, 1] }, 31_000))).toContain(
      'not on the picture',
    );
  });
});
