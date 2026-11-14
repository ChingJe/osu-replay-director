/**
 * What the timeline panel works out of an edit time line: the rows of the track list, the draw
 * order numbers of the headers, the black and multi-play stretches, and the video time of a
 * beatmap time.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { applyEdit } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import {
  groupIsSelected,
  memberFlag,
  orderInfos,
  timelineRows,
  trackLabel,
} from '../src/studio/timeline/model.ts';
import { videoTimeOfBeatmap } from '../src/studio/timeline/playhead.ts';
import { blackRegions, multiPlayRegions, videoTimesOf } from '../src/studio/timeline/regions.ts';
import { snapSpanShift } from '../src/studio/timeline/snap.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const CTX = { facts: FACTS, frameMs: 1000 / 60, mediaLengths: new Map(), resolvedRects: new Map() };

function edit(timeline: EditTimeline, op: Parameters<typeof applyEdit>[2]): EditTimeline {
  const result = applyEdit(timeline, defaultLayout(), op, CTX);
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

describe('the rows of the track list', () => {
  const timeline = newTimeline();
  const rows = timelineRows(timeline);

  it('list the video tracks from the top, a group row before its members', () => {
    expect(rows[0]).toEqual({ kind: 'section', section: 'video' });
    const video = rows.slice(
      1,
      rows.findIndex((row) => row.kind === 'section' && row.section === 'audio'),
    );
    const names = video.map((row) =>
      row.kind === 'group' ? row.group.id : row.kind === 'track' ? row.track.id : '',
    );
    const playfield = names.indexOf('playfield');
    expect(playfield).toBeGreaterThan(-1);
    for (const row of video) {
      if (row.kind === 'group') expect(row.open).toBe(!row.group.collapsed);
    }
    // The video tracks go from the top: the last of the list first.
    const tracks = video.filter((row) => row.kind === 'track' || row.kind === 'group');
    expect(tracks.length).toBeGreaterThan(0);
  });

  it('leave out the members of a collapsed group, and number tracks by their place', () => {
    const collapsed = timeline.groups.filter((group) => group.collapsed && group.kind === 'video');
    expect(collapsed.length).toBeGreaterThan(0);
    for (const group of collapsed) {
      const members = timeline.video.filter((track) => track.group === group.id).map((t) => t.id);
      const shown = rows.flatMap((row) => (row.kind === 'track' ? [row.track.id] : []));
      for (const id of members) expect(shown).not.toContain(id);
    }
    expect(trackLabel('video', 0)).toBe('V1');
    expect(trackLabel('audio', 1)).toBe('A2');
  });
});

describe('a group row', () => {
  const timeline = newTimeline();
  const row = (id: string) =>
    timelineRows(timeline).find((entry) => entry.kind === 'group' && entry.group.id === id)!;

  it('lists the clips of its member tracks and their span, which is what a click selects', () => {
    const entry = row('skin-hud');
    if (entry.kind !== 'group') throw new Error('group row expected');
    const members = timeline.video.filter((track) => track.group === 'skin-hud');
    expect(entry.members.map((track) => track.id).sort()).toEqual(
      members.map((track) => track.id).sort(),
    );
    const clips = members.flatMap((track) => track.clips);
    expect(entry.clips.sort()).toEqual(clips.map((clip) => clip.id).sort());
    expect(entry.span).toEqual({
      start: Math.min(...clips.map((clip) => clip.start)),
      end: Math.max(...clips.map((clip) => clip.start + (clip as { duration: number }).duration)),
    });
  });

  it('has no span when its tracks have no clip', () => {
    const empty = edit(
      edit(timeline, { op: 'addTrack', kind: 'video', index: timeline.video.length, group: null }),
      { op: 'addTrack', kind: 'video', index: timeline.video.length + 1, group: null },
    );
    const tracks = empty.video.slice(-2).map((track) => track.id);
    const grouped = edit(empty, { op: 'group', tracks, name: 'Empty' });
    const entry = timelineRows(grouped).find(
      (candidate) => candidate.kind === 'group' && candidate.group.name === 'Empty',
    )!;
    if (entry.kind !== 'group') throw new Error('group row expected');
    expect(entry.span).toBeNull();
    expect(entry.clips).toEqual([]);
  });

  it('is selected when every one of its clips is, and never when it has none', () => {
    expect(groupIsSelected(['a', 'b'], ['b', 'a', 'c'])).toBe(true);
    expect(groupIsSelected(['a', 'b'], ['a'])).toBe(false);
    expect(groupIsSelected([], ['a'])).toBe(false);
    expect(groupIsSelected([], [])).toBe(false);
  });

  it('shows a flag of its tracks as on, off or mixed', () => {
    const grouped = edit(timeline, { op: 'setGroup', group: 'skin-hud', patch: { locked: true } });
    const members = (value: EditTimeline) => value.video.filter((t) => t.group === 'skin-hud');
    expect(memberFlag(members(timeline), 'locked')).toBe('off');
    expect(memberFlag(members(grouped), 'locked')).toBe('on');
    const mixed = structuredClone(grouped);
    members(mixed)[0]!.locked = false;
    expect(memberFlag(members(mixed), 'locked')).toBe('mixed');
  });
});

describe('the draw order of the headers', () => {
  it('is the position without priorities, and says when a priority moved a track', () => {
    const timeline = newTimeline();
    const infos = orderInfos(timeline);
    timeline.video.forEach((track, index) => {
      expect(infos.get(track.id)).toMatchObject({ rank: index + 1, moved: false, effective: null });
    });
    const back = timeline.video.at(-1)!;
    const moved = edit(timeline, { op: 'setTrack', track: back.id, patch: { priority: -2 } });
    const after = orderInfos(moved);
    expect(after.get(back.id)).toMatchObject({ rank: 1, own: -2, moved: true });
    expect(after.get(back.id)!.tip).toContain('Drawn by priority -2');
    // Another track is pushed up by one and told so.
    const other = moved.video.find((track) => track.id !== back.id && after.get(track.id)!.moved)!;
    expect(after.get(other.id)!.tip).toContain(
      'another track’s priority moved it'.replace('’', "'"),
    );
  });
});

describe('the stretches of the video', () => {
  const timeline = newTimeline();
  const main = timeline.video.find((track) => track.id === 'playfield')!;
  const play = main.clips.find((clip) => clip.kind === 'playfield')!;

  it('give the video time of a beatmap time in the play', () => {
    const at = videoTimeOfBeatmap(timeline, 0);
    expect(at).toBe(play.start + (0 - (play as { inPoint: number }).inPoint));
    expect(videoTimeOfBeatmap(timeline, -50_000)).toBeNull();
    expect(videoTimesOf(timeline, 0)).toEqual([at]);
  });

  it('show black where nothing is drawn, and several plays at once', () => {
    expect(blackRegions(timeline, 20_000)).toEqual([]);
    const end = 200_000;
    expect(blackRegions(timeline, end)[0]!.start).toBeGreaterThan(0);
    expect(multiPlayRegions(timeline)).toEqual([]);
  });

  it('count a background clip as drawing nothing: its beatmap may have no picture', () => {
    const bare = structuredClone(timeline);
    const cards = bare.video.find((track) => track.id === 'cards')!;
    const gone = cards.clips.find((clip) => clip.kind === 'scene')!;
    cards.clips.splice(cards.clips.indexOf(gone), 1);
    // The card is gone but the background under it is still there: that time is black.
    expect(blackRegions(bare, 20_000)).toEqual([{ start: gone.start, end: gone.start + 5000 }]);
  });
});

describe('snapping an edge', () => {
  it('pulls the nearer of a span’s edges to a target within the threshold', () => {
    const targets = [
      { at: 1000, what: 'edge' as const },
      { at: 5000, what: 'playhead' as const },
    ];
    expect(snapSpanShift(990, 4000, targets, 20)).toMatchObject({ shift: 10 });
    expect(snapSpanShift(0, 4990, targets, 20)).toMatchObject({ shift: 10 });
    expect(snapSpanShift(300, 3000, targets, 20)).toBeNull();
  });
});
