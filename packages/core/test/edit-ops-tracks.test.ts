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
  return { id, kind: 'audio', name: 'Voices', collapsed: false, ...extra };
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
    // A folder: an id, a kind, a name and whether it is collapsed, nothing else.
    expect(created).toEqual({ id: created.id, kind: 'video', name: 'Cam', collapsed: false });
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
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
      clips: [],
    } as AudioTrack);
    const result = ok(base, { op: 'group', tracks: ['extra', 'game'], name: 'Sounds' });
    expect(audio(result.timeline)).toEqual(['game', 'extra', 'voice']);
    expect(result.timeline.groups[0]).toMatchObject({ kind: 'audio', name: 'Sounds' });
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
  it('dissolves the group and leaves every track as it is', () => {
    const base = grouped();
    base.video[1]!.locked = true;
    base.video[1]!.disabled = true;
    base.video[2]!.priority = 7;
    const result = ok(base, { op: 'ungroup', group: 'cam-group' });
    expect(result.timeline.groups).toEqual([]);
    const over = track(result.timeline, 'over') as VideoTrack;
    const cam = track(result.timeline, 'cam') as VideoTrack;
    expect([over.group, over.locked, over.disabled, over.priority]).toEqual([
      null,
      true,
      true,
      null,
    ]);
    expect(cam.priority).toBe(7);
    expect(video(result.timeline)).toEqual(['main', 'over', 'cam']);
    expect(result.label).toBe('Ungroup ‘Cam’');
  });

  it('leaves the values of the clips and the volumes of the tracks alone', () => {
    const base = grouped();
    const e1 = base.video[1]!.clips[0] as ElementClip;
    e1.transform.opacity = { value: 0.8, keys: [] };
    const audioBase = scenario();
    audioBase.groups = [audioGroup('voices')];
    audioBase.audio[0]!.group = 'voices';
    audioBase.audio[1]!.group = 'voices';
    audioBase.audio[1]!.volumeDb = 2;
    const result = ok(base, { op: 'ungroup', group: 'cam-group' });
    expect((clipOf(result.timeline, 'e1') as ElementClip).transform).toEqual(e1.transform);
    const sounds = ok(audioBase, { op: 'ungroup', group: 'voices' });
    expect(track(sounds.timeline, 'game')).toMatchObject({
      muted: false,
      volumeDb: 0,
      group: null,
    });
    expect(track(sounds.timeline, 'voice')).toMatchObject({ volumeDb: 2, group: null });
  });

  it('ungroups tracks that are locked', () => {
    const base = grouped();
    base.video[1]!.locked = true;
    ok(base, { op: 'ungroup', group: 'cam-group' });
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

  it('refuses a group with a locked track', () => {
    const base = grouped();
    base.video[2]!.locked = true;
    expect(refused(base, { op: 'removeGroup', group: 'cam-group' })).toBe('V3 is locked');
  });

  it('deletes a track with its clips and links', () => {
    const result = ok(scenario(), { op: 'removeTrack', track: 'main' });
    expect(video(result.timeline)).toEqual(['over', 'cam']);
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-v1']);
    expect(clipOf(result.timeline, 'pa1')).toBeDefined();
    expect(result.label).toBe('Delete V1');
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
    expect(ok(base, setTrack('over', { disabled: true })).label).toBe('Hide V2');
    expect(ok(base, setTrack('over', { disabled: false })).label).toBe('Show V2');
    expect(ok(base, setTrack('over', { priority: 5 })).label).toBe('Set draw priority of V2');
    expect(ok(base, setTrack('over', { priority: 0 })).timeline.video[1]!.priority).toBeNull();
    expect(ok(base, setTrack('over', { priority: -99 })).timeline.video[1]!.priority).toBe(-99);
    expect(ok(base, setTrack('over', { priority: 5, locked: true })).label).toBe('Change V2');
  });

  it('sets the fields of an audio track', () => {
    const base = scenario();
    expect(ok(base, setTrack('voice', { muted: true })).label).toBe('Mute A2');
    expect(ok(base, setTrack('voice', { volumeDb: -12 })).timeline.audio[1]!.volumeDb).toBe(-12);
    expect(ok(base, setTrack('voice', { volumeDb: 12 })).label).toBe('Set volume of A2');
  });

  it('refuses fields the track does not have, bad values and an empty patch', () => {
    const base = scenario();
    expect(refused(base, setTrack('over', { muted: true }))).toContain('no mute to set');
    expect(refused(base, setTrack('voice', { disabled: true }))).toContain('no output to set');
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

  it('sets the name and the fold of a group; only collapsing is no step of the history', () => {
    const base = grouped();
    const collapsed = ok(base, setGroup('cam-group', { collapsed: true }));
    expect(collapsed.history).toBe(false);
    expect(collapsed.label).toBe('Collapse ‘Cam’');
    expect(collapsed.timeline.groups[0]).toMatchObject({ collapsed: true });
    expect(ok(base, setGroup('cam-group', { name: 'Webcams' })).history).toBe(true);
    expect(ok(base, setGroup('cam-group', { name: 'Webcams' })).timeline.groups[0]!.name).toBe(
      'Webcams',
    );
  });

  it('writes a flag set on the group row to every member track, in one step', () => {
    const base = grouped();
    const hidden = ok(base, setGroup('cam-group', { disabled: true }));
    expect(hidden.label).toBe('Hide ‘Cam’');
    expect(hidden.history).toBe(true);
    expect(hidden.timeline.video.map((t) => t.disabled)).toEqual([false, true, true]);
    expect(hidden.timeline.groups[0]).toEqual(base.groups[0]);
    const locked = ok(base, setGroup('cam-group', { locked: true }));
    expect(locked.timeline.video.map((t) => t.locked)).toEqual([false, true, true]);
    // A locked member can be unlocked from the row.
    const open = ok(locked.timeline, setGroup('cam-group', { locked: false }));
    expect(open.timeline.video.map((t) => t.locked)).toEqual([false, false, false]);
    const muted = grouped();
    muted.groups = [audioGroup('voices')];
    muted.audio[0]!.group = 'voices';
    muted.audio[1]!.group = 'voices';
    muted.video[1]!.group = null;
    muted.video[2]!.group = null;
    expect(
      ok(muted, setGroup('voices', { muted: true })).timeline.audio.map((t) => t.muted),
    ).toEqual([true, true]);
    expect(ok(base, setGroup('cam-group', { disabled: true, locked: true })).label).toBe(
      'Change ‘Cam’',
    );
  });

  it('refuses group fields of the other kind, fields a group no longer has, a bad name and an empty name', () => {
    const base = grouped();
    expect(refused(base, setGroup('cam-group', { muted: true }))).toContain('no mute');
    expect(refused(base, setGroup('cam-group', { priority: 3 }))).toContain('no draw priority');
    expect(refused(base, setGroup('cam-group', { name: '' }))).toContain('Not a valid');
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

  it('adds a track to a group, changing nothing but the list', () => {
    const base = grouped();
    const result = ok(base, move(['main'], 0, 'cam-group'));
    expect(track(result.timeline, 'main').group).toBe('cam-group');
    expect(result.label).toBe('V1 joined ‘Cam’');
    expect(result.timeline.video.map((t) => ({ ...t, group: null }))).toEqual(
      base.video.map((t) => ({ ...t, group: null })),
    );
  });

  it('takes a track out of its group without changing it', () => {
    const base = grouped();
    base.video[2]!.disabled = true;
    base.video[2]!.priority = 4;
    const result = ok(base, move(['cam'], 2));
    const cam = track(result.timeline, 'cam') as VideoTrack;
    expect([cam.group, cam.disabled, cam.priority]).toEqual([null, true, 4]);
    expect(clipOf(result.timeline, 'v1')).toEqual(clipOf(base, 'v1'));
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
    const locked = grouped();
    for (const member of locked.video) member.locked = true;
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

  it('takes a locked track out of its group', () => {
    const locked = grouped();
    locked.video[2]!.locked = true;
    ok(locked, move(['cam'], 2));
  });

  it('keeps the result valid when a track moves with clips linked to others', () => {
    const result = ok(scenario(), move(['cam'], 0));
    expect(idsOf(result.timeline, 'cam')).toEqual(['v1']);
    expect(result.timeline.links).toHaveLength(3);
  });
});
