import { describe, expect, it } from 'vitest';
import type {
  AudioGroup,
  AudioTrack,
  EditTimeline,
  ElementClip,
  VideoGroup,
  VideoTrack,
} from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { videoGroup } from './edit-fixtures.ts';
import { clipOf, idsOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

function audioGroup(id: string, extra: Partial<AudioGroup> = {}): AudioGroup {
  return {
    id,
    kind: 'audio',
    name: 'Voices',
    collapsed: false,
    locked: false,
    muted: false,
    adjust: { volumeDb: { value: 0, keys: [] } },
    ...extra,
  };
}

/** The scenario with `over` and `cam` in the group `cam-group` (named "Cam"). */
function grouped(extra: Partial<VideoGroup> = {}): EditTimeline {
  const base = scenario();
  base.groups = [videoGroup('cam-group', { name: 'Cam', ...extra })];
  base.video[1]!.group = 'cam-group';
  base.video[2]!.group = 'cam-group';
  return base;
}

const video = (timeline: EditTimeline) => timeline.video.map((track) => track.id);
const audio = (timeline: EditTimeline) => timeline.audio.map((track) => track.id);
const track = (timeline: EditTimeline, id: string) =>
  [...timeline.video, ...timeline.audio].find((candidate) => candidate.id === id)!;
const group = (name = 'Group'): TimelineEdit => ({ op: 'group', tracks: ['over', 'cam'], name });

describe('group', () => {
  it('makes a group of tracks that are next to each other', () => {
    const result = ok(scenario(), group('Cam'));
    const created = result.timeline.groups[0] as VideoGroup;
    expect(created).toMatchObject({
      kind: 'video',
      name: 'Cam',
      collapsed: false,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
    });
    expect(created.adjust.opacity).toEqual({ value: 1, keys: [] });
    expect(created.adjust.pivot).toBeNull();
    expect(video(result.timeline)).toEqual(['main', 'over', 'cam']);
    expect(track(result.timeline, 'over').group).toBe(created.id);
    expect(result.select).toEqual([created.id]);
    expect(result.label).toBe('Group V3, V2');
  });

  it('gathers the members at the place of the highest one; tracks between them leave the group’s place', () => {
    const result = ok(scenario(), { op: 'group', tracks: ['main', 'cam'], name: 'Mix' });
    expect(video(result.timeline)).toEqual(['over', 'main', 'cam']);
    expect(result.timeline.groups[0]!.id).toBe('group');
  });

  it('groups audio tracks, the top one on screen first', () => {
    const base = scenario();
    base.audio.push({
      id: 'extra',
      kind: 'audio',
      name: '',
      group: null,
      locked: false,
      muted: false,
      volumeDb: 0,
      clips: [],
    } as AudioTrack);
    const result = ok(base, { op: 'group', tracks: ['extra', 'game'], name: 'Sounds' });
    expect(audio(result.timeline)).toEqual(['game', 'extra', 'voice']);
    expect(result.timeline.groups[0]).toMatchObject({ kind: 'audio', muted: false });
    expect(result.timeline.groups[0]!.id).toBe('group');
  });

  it('gives each new group its own id', () => {
    const first = ok(scenario(), group('A')).timeline;
    const second = ok(first, { op: 'group', tracks: ['game', 'voice'], name: 'B' }).timeline;
    expect(second.groups.map((g) => g.id)).toEqual(['group', 'group-2']);
  });

  it('refuses video with audio, fewer than two tracks, a track already in a group, a bad name', () => {
    expect(refused(scenario(), { op: 'group', tracks: ['over', 'game'], name: 'X' })).toBe(
      'Groups hold tracks of one kind; the video and its sound stay connected by their link.',
    );
    expect(refused(scenario(), { op: 'group', tracks: ['over'], name: 'X' })).toContain(
      'at least two',
    );
    expect(refused(grouped(), { op: 'group', tracks: ['main', 'cam'], name: 'X' })).toBe(
      'V3 is already in the group "Cam". Ungroup it first.',
    );
    const named = grouped();
    named.video[2]!.name = 'Webcam';
    expect(refused(named, { op: 'group', tracks: ['main', 'cam'], name: 'X' })).toBe(
      'V3 Webcam is already in the group "Cam". Ungroup it first.',
    );
    expect(refused(scenario(), group(''))).toContain('Not a valid name');
    expect(refused(scenario(), group('x'.repeat(41)))).toContain('Not a valid name');
    expect(refused(scenario(), { op: 'group', tracks: ['over', 'nope'], name: 'X' })).toContain(
      'no track',
    );
  });
});

describe('ungroup', () => {
  it('dissolves the group and writes its flags and priority onto the tracks', () => {
    const base = grouped({ locked: true, hidden: true, disabled: true, priority: 5 });
    base.video[2]!.priority = 7;
    const result = ok(base, { op: 'ungroup', group: 'cam-group' });
    expect(result.timeline.groups).toEqual([]);
    const over = track(result.timeline, 'over') as VideoTrack;
    const cam = track(result.timeline, 'cam') as VideoTrack;
    expect([over.group, over.locked, over.hidden, over.disabled, over.priority]).toEqual([
      null,
      true,
      true,
      true,
      5,
    ]);
    expect(cam.priority).toBe(7);
    expect(video(result.timeline)).toEqual(['main', 'over', 'cam']);
    expect(result.label).toBe('Ungroup ‘Cam’');
  });

  it('writes an audio group’s mute and bakes a constant volume into the tracks', () => {
    const base = scenario();
    base.groups = [
      audioGroup('voices', { muted: true, adjust: { volumeDb: { value: -6, keys: [] } } }),
    ];
    base.audio[0]!.group = 'voices';
    base.audio[1]!.group = 'voices';
    base.audio[1]!.volumeDb = 2;
    const result = ok(base, { op: 'ungroup', group: 'voices' });
    expect(result.timeline.groups).toEqual([]);
    expect(track(result.timeline, 'game')).toMatchObject({
      muted: true,
      volumeDb: -6,
      group: null,
    });
    expect(track(result.timeline, 'voice')).toMatchObject({ volumeDb: -4 });
  });

  it('bakes a constant opacity and position into the clips of every member', () => {
    const base = grouped();
    const adjust = (base.groups[0] as VideoGroup).adjust;
    adjust.opacity = { value: 0.5, keys: [] };
    adjust.position = { value: [10, 20], keys: [] };
    const e1 = base.video[1]!.clips[0] as ElementClip;
    e1.transform.opacity = {
      value: 0.8,
      keys: [{ id: 'k1', at: 0, value: 0.4, curve: [0, 0, 1, 1] }],
    };
    e1.transform.position = {
      value: [1, 2],
      keys: [{ id: 'k1', at: 100, value: [3, 4], curve: 'hold' }],
    };
    const result = ok(base, { op: 'ungroup', group: 'cam-group' });
    const baked = clipOf(result.timeline, 'e1') as ElementClip;
    expect(baked.transform.opacity.value).toBeCloseTo(0.4, 12);
    expect(baked.transform.opacity.keys[0]!.value).toBeCloseTo(0.2, 12);
    expect(baked.transform.position.value).toEqual([11, 22]);
    expect(baked.transform.position.keys[0]!.value).toEqual([13, 24]);
    const v1 = clipOf(result.timeline, 'v1') as ElementClip;
    expect(v1.transform.opacity.value).toBe(0.5);
    expect(v1.transform.position.value).toEqual([10, 20]);
  });

  it('refuses what the simple baking cannot do exactly (animation, scale, rotation)', () => {
    const scaled = grouped();
    (scaled.groups[0] as VideoGroup).adjust.scale = { value: 1.5, keys: [] };
    expect(refused(scaled, { op: 'ungroup', group: 'cam-group' })).toContain('cannot be baked yet');
    const animated = grouped();
    (animated.groups[0] as VideoGroup).adjust.opacity = {
      value: 1,
      keys: [{ id: 'k1', at: 0, value: 0, curve: [0, 0, 1, 1] }],
    };
    expect(refused(animated, { op: 'ungroup', group: 'cam-group' })).toContain(
      'cannot be baked yet',
    );
  });

  it('refuses to bake into a locked track, but ungroups a default group of locked tracks', () => {
    const base = grouped();
    (base.groups[0] as VideoGroup).adjust.opacity = { value: 0.5, keys: [] };
    base.video[1]!.locked = true;
    expect(refused(base, { op: 'ungroup', group: 'cam-group' })).toBe('V2 is locked');
    const plain = grouped();
    plain.video[1]!.locked = true;
    ok(plain, { op: 'ungroup', group: 'cam-group' });
  });

  it('refuses an unknown group', () => {
    expect(refused(scenario(), { op: 'ungroup', group: 'nope' })).toContain('no group');
  });
});

describe('delete a group or a track', () => {
  it('deletes a group with its tracks, their clips and the links of those', () => {
    const result = ok(grouped(), { op: 'removeGroup', group: 'cam-group' });
    expect(video(result.timeline)).toEqual(['main']);
    expect(result.timeline.groups).toEqual([]);
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-g1', 'link-g2']);
    expect(clipOf(result.timeline, 'm1')).toBeDefined();
    expect(result.label).toBe('Delete group ‘Cam’');
  });

  it('refuses a locked group or a group with a locked track', () => {
    expect(refused(grouped({ locked: true }), { op: 'removeGroup', group: 'cam-group' })).toBe(
      'V2 is locked',
    );
    const base = grouped();
    base.video[2]!.locked = true;
    expect(refused(base, { op: 'removeGroup', group: 'cam-group' })).toBe('V3 is locked');
  });

  it('deletes a track with its clips and links; clips that followed it follow nothing', () => {
    const base = scenario();
    (base.video[2]!.clips[0] as ElementClip).follows = 'main';
    (base.video[1]!.clips[0] as ElementClip).follows = 'main';
    const result = ok(base, { op: 'removeTrack', track: 'main' });
    expect(video(result.timeline)).toEqual(['over', 'cam']);
    expect((clipOf(result.timeline, 'e1') as ElementClip).follows).toBeNull();
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-v1']);
    expect(clipOf(result.timeline, 'pa1')).toBeDefined();
    expect(result.label).toBe('Delete V1');
  });

  it('refuses when a clip on a locked track follows the deleted track, naming that track', () => {
    const base = scenario();
    (base.video[1]!.clips[0] as ElementClip).follows = 'main';
    base.video[1]!.locked = true;
    const reason = refused(base, { op: 'removeTrack', track: 'main' });
    expect(reason).toContain('V2 is locked');
    expect(reason).toContain('follows a track that would be deleted');
  });

  it('deletes the group with its last track, and keeps one with a single track', () => {
    const base = scenario();
    base.groups = [videoGroup('solo')];
    base.video[1]!.group = 'solo';
    expect(ok(base, { op: 'removeTrack', track: 'over' }).timeline.groups).toEqual([]);
    const pair = grouped();
    expect(ok(pair, { op: 'removeTrack', track: 'over' }).timeline.groups).toHaveLength(1);
  });

  it('refuses a locked track', () => {
    const base = scenario();
    base.video[1]!.locked = true;
    expect(refused(base, { op: 'removeTrack', track: 'over' })).toBe('V2 is locked');
    expect(refused(scenario(), { op: 'removeTrack', track: 'nope' })).toContain('no track');
  });
});

describe('add a track', () => {
  const add = (
    kind: 'video' | 'audio',
    index: number,
    groupId: string | null = null,
  ): TimelineEdit => ({
    op: 'addTrack',
    kind,
    index,
    group: groupId,
  });

  it('adds a track on top, at the bottom, or in the middle', () => {
    const top = ok(scenario(), add('video', 3));
    expect(video(top.timeline)).toEqual(['main', 'over', 'cam', 'video']);
    expect(top.label).toBe('Add video track');
    expect(top.select).toEqual(['video']);
    expect(audio(ok(scenario(), add('audio', 2)).timeline)).toEqual(['game', 'voice', 'audio']);
    expect(video(ok(scenario(), add('video', 1)).timeline)).toEqual([
      'main',
      'video',
      'over',
      'cam',
    ]);
    const empty = ok(scenario(), add('video', 3)).timeline.video[3]!;
    expect(empty).toMatchObject({
      name: '',
      group: null,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
      clips: [],
    });
  });

  it('adds a track into a group within the group’s tracks, or just above or below it', () => {
    const base = grouped();
    expect(track(ok(base, add('video', 1, 'cam-group')).timeline, 'video').group).toBe('cam-group');
    expect(track(ok(base, add('video', 3, 'cam-group')).timeline, 'video').group).toBe('cam-group');
    expect(track(ok(base, add('video', 1)).timeline, 'video').group).toBeNull();
    expect(track(ok(base, add('video', 3)).timeline, 'video').group).toBeNull();
  });

  it('refuses a place inside a group, outside the list, or a group of the other kind', () => {
    expect(refused(grouped(), add('video', 2))).toContain('inside the group ‘Cam’');
    expect(refused(grouped(), add('video', 0, 'cam-group'))).toContain('goes among its tracks');
    expect(refused(scenario(), add('video', 9))).toContain('no such place');
    expect(refused(scenario(), add('video', -1))).toContain('no such place');
    const base = grouped();
    base.groups.push(audioGroup('voices'));
    base.audio[1]!.group = 'voices';
    expect(refused(base, add('video', 1, 'voices'))).toContain('cannot go into');
  });

  it('refuses beyond the limit', () => {
    let base = scenario();
    while (base.video.length < 64) base = ok(base, add('video', base.video.length)).timeline;
    expect(refused(base, add('video', 64))).toContain('at most 64');
  });
});

describe('set a track or group', () => {
  const setTrack = (trackId: string, patch: object): TimelineEdit =>
    ({ op: 'setTrack', track: trackId, patch }) as TimelineEdit;
  const setGroup = (groupId: string, patch: object): TimelineEdit =>
    ({ op: 'setGroup', group: groupId, patch }) as TimelineEdit;

  it('sets the fields of a video track, with a label for each', () => {
    const base = scenario();
    expect(ok(base, setTrack('over', { name: 'Titles' })).label).toBe('Rename V2');
    expect(ok(base, setTrack('over', { locked: true })).label).toBe('Lock V2');
    expect(ok(base, setTrack('over', { hidden: true })).label).toBe('Hide V2');
    expect(ok(base, setTrack('over', { disabled: true })).label).toBe('Disable V2');
    expect(ok(base, setTrack('over', { priority: 5 })).label).toBe('Set draw priority of V2');
    expect(ok(base, setTrack('over', { priority: 0 })).timeline.video[1]!.priority).toBeNull();
    expect(ok(base, setTrack('over', { priority: -99 })).timeline.video[1]!.priority).toBe(-99);
    expect(ok(base, setTrack('over', { priority: 5, locked: true })).label).toBe('Change V2');
  });

  it('sets the fields of an audio track', () => {
    const base = scenario();
    expect(ok(base, setTrack('voice', { muted: true })).label).toBe('Mute A2');
    expect(ok(base, setTrack('voice', { volumeDb: -12 })).timeline.audio[1]!.volumeDb).toBe(-12);
    expect(ok(base, setTrack('voice', { volumeDb: 12 })).label).toBe('Set volumeDb of A2');
  });

  it('refuses fields the track does not have, bad values and an empty patch', () => {
    const base = scenario();
    expect(refused(base, setTrack('over', { muted: true }))).toContain('no muted to set');
    expect(refused(base, setTrack('voice', { hidden: true }))).toContain('no hidden to set');
    expect(refused(base, setTrack('over', { name: 'x'.repeat(41) }))).toContain('Not a valid');
    expect(refused(base, setTrack('over', { priority: 100 }))).toContain('Not a valid');
    expect(refused(base, setTrack('over', { priority: 1.5 }))).toContain('Not a valid');
    expect(refused(base, setTrack('voice', { volumeDb: 13 }))).toContain('Not a valid');
    expect(refused(base, setTrack('over', { locked: 'yes' }))).toContain('Not a valid');
    expect(refused(base, setTrack('over', {}))).toBe('Nothing to change');
    expect(refused(base, setTrack('nope', { locked: true }))).toContain('no track');
  });

  it('unlocks a locked track (a lock does not stop editing the track itself)', () => {
    const base = scenario();
    base.video[1]!.locked = true;
    expect(ok(base, setTrack('over', { locked: false })).label).toBe('Unlock V2');
  });

  it('sets the fields of a group; only collapsing is no step of the history', () => {
    const base = grouped();
    const collapsed = ok(base, setGroup('cam-group', { collapsed: true }));
    expect(collapsed.history).toBe(false);
    expect(collapsed.label).toBe('Collapse ‘Cam’');
    expect(ok(base, setGroup('cam-group', { collapsed: true, locked: true })).history).toBe(true);
    expect(ok(base, setGroup('cam-group', { name: 'Webcams' })).history).toBe(true);
    expect(ok(base, setGroup('cam-group', { priority: 3 })).timeline.groups[0]).toMatchObject({
      priority: 3,
    });
    expect(ok(base, setGroup('cam-group', { hidden: true })).label).toBe('Hide ‘Cam’');
  });

  it('refuses group fields of the other kind, a bad name and an empty name', () => {
    const base = grouped();
    expect(refused(base, setGroup('cam-group', { muted: true }))).toContain('no muted');
    expect(refused(base, setGroup('cam-group', { name: '' }))).toContain('Not a valid');
    expect(refused(base, setGroup('cam-group', { priority: 0.5 }))).toContain('Not a valid');
    expect(refused(base, setGroup('nope', { locked: true }))).toContain('no group');
  });
});

describe('move tracks', () => {
  const move = (tracks: string[], index: number, groupId: string | null = null): TimelineEdit => ({
    op: 'moveTracks',
    tracks,
    index,
    group: groupId,
  });

  it('moves a track within the list', () => {
    const result = ok(scenario(), move(['main'], 2));
    expect(video(result.timeline)).toEqual(['over', 'cam', 'main']);
    expect(result.label).toBe('Move V3');
    expect(audio(ok(scenario(), move(['game'], 1)).timeline)).toEqual(['voice', 'game']);
  });

  it('adds a track to a group; the label says that the group’s adjustments now apply', () => {
    const base = grouped();
    const plain = ok(base, move(['main'], 0, 'cam-group'));
    expect(track(plain.timeline, 'main').group).toBe('cam-group');
    expect(plain.label).toBe('V1 joined ‘Cam’');
    const adjusted = grouped();
    (adjusted.groups[0] as VideoGroup).adjust.opacity = { value: 0.5, keys: [] };
    expect(ok(adjusted, move(['main'], 0, 'cam-group')).label).toBe(
      "V1 joined ‘Cam’ (the group's adjustments and priority now apply)",
    );
    expect(ok(grouped({ priority: 3 }), move(['main'], 2, 'cam-group')).label).toContain(
      'priority now apply',
    );
  });

  it('takes a track out of its group: the group’s flags and priority go onto the track, its clips are baked', () => {
    const base = grouped({ hidden: true, priority: 4 });
    (base.groups[0] as VideoGroup).adjust.opacity = { value: 0.5, keys: [] };
    const result = ok(base, move(['cam'], 2));
    const cam = track(result.timeline, 'cam') as VideoTrack;
    expect([cam.group, cam.hidden, cam.priority]).toEqual([null, true, 4]);
    expect((clipOf(result.timeline, 'v1') as ElementClip).transform.opacity.value).toBe(0.5);
    // What stays in the group is untouched.
    expect((clipOf(result.timeline, 'e1') as ElementClip).transform.opacity.value).toBe(1);
    expect(track(result.timeline, 'over').group).toBe('cam-group');
    expect(result.timeline.groups).toHaveLength(1);
  });

  it('deletes the group when its last track leaves it', () => {
    const base = scenario();
    base.groups = [videoGroup('solo')];
    base.video[1]!.group = 'solo';
    const result = ok(base, move(['over'], 0));
    expect(result.timeline.groups).toEqual([]);
    expect(track(result.timeline, 'over').group).toBeNull();
  });

  it('moves a track from one group to another', () => {
    const base = grouped();
    base.groups.push(videoGroup('other', { name: 'Other' }));
    base.video[0]!.group = 'other';
    const result = ok(base, move(['main'], 1, 'cam-group'));
    expect(track(result.timeline, 'main').group).toBe('cam-group');
    expect(result.timeline.groups.map((g) => g.id)).toEqual(['cam-group']);
  });

  it('moves a whole group, only to the top level', () => {
    const base = grouped();
    const result = ok(base, move(['over', 'cam'], 0, 'cam-group'));
    expect(video(result.timeline)).toEqual(['over', 'cam', 'main']);
    expect(result.label).toBe('Move ‘Cam’');
    expect(result.timeline.groups).toHaveLength(1);
    // Locks do not stop moving tracks.
    const locked = grouped({ locked: true });
    ok(locked, move(['over', 'cam'], 0, 'cam-group'));
  });

  it('keeps a group’s own track order whatever order the tracks are named in', () => {
    const result = ok(grouped(), move(['cam', 'over'], 0, 'cam-group'));
    expect(video(result.timeline)).toEqual(['over', 'cam', 'main']);
  });

  it('refuses to put a group in a group, a track between a group’s tracks, and other invalid drops', () => {
    const base = ok(grouped(), { op: 'addTrack', kind: 'video', index: 1, group: null }).timeline;
    base.groups.push(videoGroup('other', { name: 'Other' }));
    base.video[0]!.group = 'other';
    base.video[1]!.group = 'other';
    expect(refused(base, move(['over', 'cam'], 1, 'cam-group'))).toContain('inside another group');
    const between = grouped();
    expect(refused(between, move(['main'], 1))).toContain('inside the group ‘Cam’');
    expect(refused(between, move(['main'], 5, 'cam-group'))).toContain('no such place');
    expect(refused(scenario(), move(['main', 'over'], 0))).toContain(
      'one track, or all the tracks of one group',
    );
    expect(refused(scenario(), move(['main', 'game'], 0))).toContain('keep to their own areas');
    expect(refused(scenario(), move([], 0))).toContain('Select a track');
    expect(refused(scenario(), move(['main'], 0))).toBe('Nothing to move');
    expect(refused(scenario(), move(['over'], 0, 'nope'))).toContain('no group');
    const mixed = grouped();
    mixed.groups.push(audioGroup('voices'));
    mixed.audio[1]!.group = 'voices';
    expect(refused(mixed, move(['main'], 0, 'voices'))).toContain('cannot go into');
  });

  it('refuses to take a track out of a group whose baking it cannot do or that locks the track', () => {
    const scaled = grouped();
    (scaled.groups[0] as VideoGroup).adjust.scale = { value: 2, keys: [] };
    expect(refused(scaled, move(['cam'], 2))).toContain('cannot be baked yet');
    const locked = grouped();
    (locked.groups[0] as VideoGroup).adjust.opacity = { value: 0.5, keys: [] };
    locked.video[2]!.locked = true;
    expect(refused(locked, move(['cam'], 2))).toBe('V3 is locked');
    const plain = grouped();
    plain.video[2]!.locked = true;
    ok(plain, move(['cam'], 2));
  });

  it('keeps the result valid when a track moves with clips linked to others', () => {
    const result = ok(scenario(), move(['cam'], 0));
    expect(idsOf(result.timeline, 'cam')).toEqual(['v1']);
    expect(result.timeline.links).toHaveLength(3);
  });
});
