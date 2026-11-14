import { defaultLayout } from '@ord/core';
import type { PlacedElement, VideoLayout } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, applyEdit } from '@ord/core/edit';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { peekTarget } from '../src/studio/monitor/peek-target.ts';
import { formatClock } from '../src/ui/time-format.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const FILE = 'f'.repeat(64);
const PICTURE = 'a'.repeat(64);
const FRAME = 1000 / 60;

/** The default layout with a video and a picture of the user's, each showing a file. */
function layoutWithFiles(): VideoLayout {
  const base = defaultLayout();
  const playfield = base.elements.find((element) => element.type === 'playfield')!;
  const own = (id: string, type: 'video' | 'image', file: string): PlacedElement => ({
    ...playfield,
    id,
    type,
    styleId: type === 'video' ? 'video.default' : 'image.default',
    options: { file },
    scenes: ['gameplay'],
  });
  return {
    elements: [
      ...base.elements,
      own('custom-1', 'video', FILE),
      own('custom-2', 'image', PICTURE),
      own('custom-3', 'video', FILE),
    ],
  };
}

const LAYOUT = layoutWithFiles();
const CONTEXT = {
  facts: FACTS,
  frameMs: FRAME,
  mediaLengths: new Map<string, number>(),
  resolvedRects: new Map(),
};

function apply(timeline: EditTimeline, edit: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, LAYOUT, edit, CONTEXT);
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

const isVideo = (sha256: string): boolean => sha256 === FILE;
const find = (timeline: EditTimeline, elementId: string) =>
  timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'element' && clip.elementId === elementId)!;

/** A project with the video (one minute of its file from 10 s in) and a picture on the time line. */
function scenario(): { before: EditTimeline; video: string; picture: string; other: string } {
  const params = {
    rules: DEFAULT_TIMELINE_RULES,
    gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
    extendEndCard: false,
  };
  let timeline = newTimeline();
  timeline = apply(timeline, {
    op: 'placeMedia',
    item: { kind: 'element', elementId: 'custom-1', inPoint: 10_000, duration: 60_000, sounds: [] },
    at: 100_000,
    track: null,
    params,
  });
  timeline = apply(timeline, {
    op: 'placeMedia',
    item: { kind: 'element', elementId: 'custom-2', inPoint: 0, duration: 5000, sounds: [] },
    at: 100_000,
    track: null,
    params,
  });
  timeline = apply(timeline, {
    op: 'placeMedia',
    item: { kind: 'element', elementId: 'custom-3', inPoint: 0, duration: 8000, sounds: [] },
    at: 200_000,
    track: null,
    params,
  });
  return {
    before: timeline,
    video: find(timeline, 'custom-1').id,
    picture: find(timeline, 'custom-2').id,
    other: find(timeline, 'custom-3').id,
  };
}

describe('the frame shown while a clip’s in or out point is dragged', () => {
  const { before, video, picture, other } = scenario();
  const show = (after: EditTimeline, selected: string[] = [video]) =>
    peekTarget(before, after, LAYOUT, isVideo, selected, FRAME);

  it('is the frame at the new in point for a slip', () => {
    const after = apply(before, {
      op: 'setClip',
      clip: video,
      patch: { inPoint: 25_000 },
      alone: false,
    });
    expect(show(after)).toEqual({
      sha256: FILE,
      clip: video,
      kind: 'In-point',
      at: 25_000,
      frame: 25_000,
    });
  });

  it('is the frame at the new in point when the start is trimmed', () => {
    const start = (find(before, 'custom-1') as { start: number }).start;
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
    const clip = find(before, 'custom-1') as { start: number; duration: number };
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
    const clip = find(before, 'custom-2') as { start: number };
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
    let after = apply(before, {
      op: 'setClip',
      clip: video,
      patch: { inPoint: 12_000 },
      alone: false,
    });
    after = apply(after, { op: 'setClip', clip: other, patch: { inPoint: 3000 }, alone: false });
    expect(show(after, [video, other])?.clip).toBe(other);
    expect(show(after, [other, video])?.clip).toBe(video);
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
