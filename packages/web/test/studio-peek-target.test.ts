import { builtinSceneChoices } from '@ord/core';
import type { AssetRef } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, applyEdit } from '@ord/core/edit';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { peekTarget } from '../src/studio/monitor/peek-target.ts';
import { formatClock } from '../src/ui/time-format.ts';
import { editContext, newTimeline } from './project-fixtures.ts';

const FILE: AssetRef = { sha256: 'f'.repeat(64), type: 'mp4', name: 'clip.mp4' };
const PICTURE: AssetRef = { sha256: 'a'.repeat(64), type: 'png', name: 'logo.png' };
const FRAME = 1000 / 60;

function apply(timeline: EditTimeline, edit: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, edit, editContext());
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

const isVideo = (sha256: string): boolean => sha256 === FILE.sha256;
const find = (timeline: EditTimeline, id: string) =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === id)!;

/** A project with the video (one minute of its file from 10 s in) and a picture on the time line. */
function scenario(): { before: EditTimeline; video: string; picture: string; other: string } {
  const params = {
    rules: DEFAULT_TIMELINE_RULES,
    cards: builtinSceneChoices(),
    gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
  };
  let timeline = newTimeline();
  /** Places `item` and gives the id of its picture clip. */
  const place = (item: Extract<TimelineEdit, { op: 'placeMedia' }>['item'], at: number): string => {
    const result = applyEdit(
      timeline,
      { op: 'placeMedia', item, at, track: null, params },
      editContext(),
    );
    if (!result.ok) throw new Error(result.reason);
    timeline = result.timeline;
    return result.select![0]!;
  };
  const video = place(
    {
      kind: 'video',
      asset: FILE,
      inPoint: 10_000,
      duration: 60_000,
      sounds: [],
    },
    100_000,
  );
  const picture = place(
    { kind: 'picture', asset: PICTURE, inPoint: 0, duration: 5000, sounds: [] },
    100_000,
  );
  const other = place(
    { kind: 'video', asset: FILE, inPoint: 0, duration: 8000, sounds: [] },
    200_000,
  );
  return { before: timeline, video, picture, other };
}

describe('the frame shown while a clip’s in or out point is dragged', () => {
  const { before, video, picture, other } = scenario();
  const show = (after: EditTimeline, selected: string[] = [video]) =>
    peekTarget(before, after, isVideo, selected, FRAME);

  it('is the frame at the new in point when the start is trimmed', () => {
    const start = (find(before, video) as { start: number }).start;
    const after = apply(before, {
      op: 'trim',
      clips: [video],
      edge: 'start',
      to: start + 5000,
      alone: false,
    });
    const target = show(after)!;
    expect(target.kind).toBe('In-point');
    expect(target.at).toBeCloseTo(15_000, 3);
  });

  it('is the last frame before the new out point when the end is trimmed', () => {
    const clip = find(before, video) as { start: number; duration: number };
    const after = apply(before, {
      op: 'trim',
      clips: [video],
      edge: 'end',
      to: clip.start + clip.duration - 4000,
      alone: false,
    });
    const target = show(after)!;
    expect(target.kind).toBe('Out-point');
    expect(target.at).toBeCloseTo(10_000 + 56_000, 3);
    expect(target.frame).toBeCloseTo(target.at - FRAME, 6);
  });

  it('shows nothing for a move, for a picture, or when nothing changed', () => {
    const moved = apply(before, { op: 'move', clips: [video], delta: 1000, alone: false });
    expect(show(moved)).toBeNull();
    const clip = find(before, picture) as { start: number };
    const trimmed = apply(before, {
      op: 'trim',
      clips: [picture],
      edge: 'end',
      to: clip.start + 3000,
      alone: false,
    });
    expect(show(trimmed, [picture])).toBeNull();
    expect(show(before)).toBeNull();
  });

  it('shows the clip selected last when several changed', () => {
    const first = find(before, video) as { start: number };
    const second = find(before, other) as { start: number };
    let after = apply(before, {
      op: 'trim',
      clips: [video],
      edge: 'start',
      to: first.start + 2000,
      alone: false,
    });
    after = apply(after, {
      op: 'trim',
      clips: [other],
      edge: 'start',
      to: second.start + 1000,
      alone: false,
    });
    expect(show(after, [video, other])?.clip).toBe(other);
    expect(show(after, [other, video])?.clip).toBe(video);
  });

  it('is of the pressed clip when the edges of several are dragged, else none', () => {
    const ends = apply(before, {
      op: 'trimTogether',
      clips: [video, picture, other],
      edge: 'end',
      to: 104_000,
    });
    const shown = (held: string) =>
      peekTarget(before, ends, isVideo, [video, picture, other], FRAME, held);
    expect(shown(video)?.clip).toBe(video);
    expect(shown(other)?.clip).toBe(other);
    expect(shown(picture)).toBeNull();
  });
});

describe('a time in a file', () => {
  it('shows hours only from an hour, and hundredths of a second', () => {
    expect(formatClock(0)).toBe('0:00.00');
    expect(formatClock(5_070)).toBe('0:05.07');
    expect(formatClock(299_900)).toBe('4:59.90');
    expect(formatClock(5_107_900)).toBe('1:25:07.90');
    expect(formatClock(7_296_000)).toBe('2:01:36.00');
    expect(formatClock(-1500)).toBe('-0:01.50');
  });
});
