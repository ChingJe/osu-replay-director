/**
 * The keys that go to the start or end, to the previous or next edit point and select every clip
 * (both key sets), and the edit points themselves: locked and hidden tracks have none.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { clipEnd, timelineEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { matchTimelineKey, setTimelineKeymap } from '../src/keys/shortcuts.ts';
import { KEYMAP_PRESETS } from '../src/keys/timeline-keys.ts';
import { runStudioAction } from '../src/studio/studio-actions.ts';
import {
  editPoints,
  neighbourEditPoint,
  selectableClips,
} from '../src/studio/timeline/edit-points.ts';
import { newState, newTimeline } from './project-fixtures.ts';
import type { StudioProject } from '../src/project/project.ts';

const press = (
  code: string,
  extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
) => ({ code, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...extra });

afterEach(() => setTimelineKeymap('premiere'));

describe('the keys', () => {
  it.each([...KEYMAP_PRESETS])('match in the %s set', (preset) => {
    setTimelineKeymap(preset);
    const action = (code: string, extra = {}) => matchTimelineKey(press(code, extra))?.action;
    expect(action('Home')).toEqual({ type: 'goTo', where: 'start' });
    expect(action('End')).toEqual({ type: 'goTo', where: 'end' });
    expect(action('ArrowUp')).toEqual({ type: 'editPoint', direction: 'previous' });
    expect(action('ArrowDown')).toEqual({ type: 'editPoint', direction: 'next' });
    expect(action('KeyA', { ctrlKey: true })).toEqual({ type: 'selectAll' });
    // Ctrl+Shift+A is still the deselect.
    expect(action('KeyA', { ctrlKey: true, shiftKey: true })).toEqual({ type: 'deselect' });
    expect(action('ArrowLeft')).toEqual({ type: 'frame', frames: -1 });
    expect(action('ArrowRight', { shiftKey: true })).toEqual({ type: 'frame', frames: 5 });
    expect(action('ArrowLeft', { shiftKey: true })).toEqual({ type: 'frame', frames: -5 });
  });
});

/** A timeline of two video tracks and an audio track, cut down to a few known clips. */
function fixture(): EditTimeline {
  const base = newTimeline();
  const rate = base.clockRate;
  const take = (trackIndex: number, starts: number[]) => {
    const track = base.video[trackIndex]!;
    const clip = track.clips[0]!;
    track.clips = starts.map((start, i) => ({ ...clip, id: `t${trackIndex}c${i}`, start }));
  };
  take(0, [1000]);
  take(1, [3000]);
  return { ...base, clockRate: rate, audio: [] } as EditTimeline;
}

describe('the edit points', () => {
  it('are the starts and ends of the clips on the unlocked, visible tracks', () => {
    const timeline = fixture();
    const points = editPoints(timeline);
    expect(points).toEqual([...points].sort((a, b) => a - b));
    const clips = timeline.video.flatMap((t) => t.clips);
    for (const clip of clips) {
      expect(points).toContain(clip.start);
      expect(points).toContain(clipEnd(clip, timeline.clockRate));
    }
  });

  it('leave out a locked track and a hidden one', () => {
    const timeline = fixture();
    const [a, b] = timeline.video;
    const lockedStart = a!.clips[0]!.start;
    a!.locked = true;
    b!.disabled = true;
    const points = editPoints(timeline);
    expect(points).not.toContain(lockedStart);
    for (const clip of b!.clips) expect(points).not.toContain(clip.start);
  });

  it('find the neighbours, and null past the ends', () => {
    const timeline = fixture();
    const points = editPoints(timeline);
    const first = points[0]!;
    const last = points[points.length - 1]!;
    expect(neighbourEditPoint(timeline, first, 'previous')).toBeNull();
    expect(neighbourEditPoint(timeline, last, 'next')).toBeNull();
    expect(neighbourEditPoint(timeline, first, 'next')).toBe(points[1]);
    expect(neighbourEditPoint(timeline, last, 'previous')).toBe(points[points.length - 2]);
    // From between two points, each way gives the one on its side.
    const mid = (points[0]! + points[1]!) / 2;
    expect(neighbourEditPoint(timeline, mid, 'previous')).toBe(points[0]);
    expect(neighbourEditPoint(timeline, mid, 'next')).toBe(points[1]);
  });

  it('give nothing on a timeline whose tracks are all locked', () => {
    const timeline = fixture();
    for (const track of timeline.video) track.locked = true;
    expect(editPoints(timeline)).toEqual([]);
    expect(neighbourEditPoint(timeline, 0, 'next')).toBeNull();
    expect(selectableClips(timeline)).toEqual([]);
  });
});

describe('the studio actions', () => {
  function host(videoTime: number) {
    const state = newState({
      layout: defaultLayout(),
      timeline: newTimeline(),
      inOut: { in: null, out: null },
    } as StudioProject);
    const seen: number[] = [];
    const base = {
      state,
      controller: { pause: () => {}, playPause: () => {}, playing: false },
      frameMs: 20,
      videoTime,
      seek: (ms: number) => void seen.push(ms),
      toggleLoop: () => {},
      maximize: () => {},
      fitMonitor: () => {},
      toggleMixer: () => {},
      save: () => {},
      saveAs: () => {},
      renameProject: () => {},
    };
    return { base, seen, state };
  }

  it('go to the start and the end of the video', () => {
    const { base, seen, state } = host(500);
    expect(runStudioAction({ type: 'goTo', where: 'start' }, base)).toBe(true);
    runStudioAction({ type: 'goTo', where: 'end' }, base);
    expect(seen).toEqual([0, timelineEnd(state.timeline)]);
  });

  it('step five frames', () => {
    const { base, seen } = host(1000);
    runStudioAction({ type: 'frame', frames: 5 }, base);
    runStudioAction({ type: 'frame', frames: -5 }, base);
    expect(seen).toEqual([1100, 900]);
  });

  it('go to the next and previous edit point, and stay put with none', () => {
    const { base, seen, state } = host(1);
    const points = editPoints(state.timeline);
    runStudioAction({ type: 'editPoint', direction: 'next' }, { ...base, videoTime: points[0]! });
    runStudioAction(
      { type: 'editPoint', direction: 'previous' },
      { ...base, videoTime: points[1]! },
    );
    expect(seen).toEqual([points[1], points[0]]);
    runStudioAction(
      { type: 'editPoint', direction: 'previous' },
      { ...base, videoTime: points[0]! },
    );
    expect(seen).toHaveLength(2);
  });

  it('select every clip on the unlocked tracks', () => {
    const { base, state } = host(0);
    runStudioAction({ type: 'selectAll' }, base);
    expect([...state.selected.clips].sort()).toEqual([...selectableClips(state.timeline)].sort());
    expect(state.selected.clips.length).toBeGreaterThan(1);
  });
});
