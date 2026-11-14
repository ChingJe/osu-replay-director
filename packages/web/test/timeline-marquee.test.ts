/** What the box dragged from empty space does to the selection. */
import { describe, expect, it } from 'vitest';
import {
  collapsedGroupTouched,
  marqueeMode,
  selectionAfterBox,
} from '../src/studio/timeline/marquee.ts';
import type { TimelineSelection } from '../src/project/studio-state.ts';
import { newTimeline } from './project-fixtures.ts';

const base = (clips: string[], rest: Partial<TimelineSelection> = {}): TimelineSelection => ({
  clips,
  tracks: [],
  gap: null,
  transition: null,
  ...rest,
});

describe('the modifier keys of a box', () => {
  const keys = (shiftKey: boolean, ctrlKey: boolean, metaKey = false) =>
    marqueeMode({ shiftKey, ctrlKey, metaKey });
  it('replaces without a key, adds with Shift, toggles with Ctrl or Cmd', () => {
    expect(keys(false, false)).toBe('replace');
    expect(keys(true, false)).toBe('add');
    expect(keys(false, true)).toBe('toggle');
    expect(keys(false, false, true)).toBe('toggle');
    // Ctrl wins when both are held (as for a click on a clip).
    expect(keys(true, true)).toBe('toggle');
  });
});

describe('the selection a box gives', () => {
  it('is what the box touches, and nothing when it touches nothing', () => {
    expect(selectionAfterBox(base(['a']), ['b', 'c'], 'replace')).toEqual({ clips: ['b', 'c'] });
    expect(selectionAfterBox(base(['a']), [], 'replace')).toBeNull();
  });

  it('adds what it touches to the selection with Shift, once', () => {
    expect(selectionAfterBox(base(['a', 'b']), ['b', 'c'], 'add')).toEqual({
      clips: ['a', 'b', 'c'],
    });
  });

  it('toggles what it touches with Ctrl: selected ones leave, the others join', () => {
    expect(selectionAfterBox(base(['a', 'b']), ['b', 'c'], 'toggle')).toEqual({
      clips: ['a', 'c'],
    });
  });

  it('drops selected tracks when it touches clips: clips and rows are not mixed', () => {
    const picked = base(['a'], { tracks: ['v2'] });
    for (const mode of ['add', 'toggle'] as const) {
      expect(selectionAfterBox(picked, ['b'], mode)).toEqual({ clips: ['a', 'b'] });
    }
  });

  it('changes nothing when it touches nothing, whatever is selected', () => {
    const picked = base([], { tracks: ['v2'] });
    for (const mode of ['add', 'toggle'] as const) {
      expect(selectionAfterBox(picked, [], mode)).toEqual({ clips: [], tracks: ['v2'] });
    }
  });

  it('gives the same selection again when the box touches the same clips (live updates)', () => {
    const picked = base(['a']);
    const once = selectionAfterBox(picked, ['b'], 'toggle');
    expect(selectionAfterBox(picked, ['b'], 'toggle')).toEqual(once);
  });
});

describe('a box over the row of a collapsed group', () => {
  const timeline = newTimeline();
  const members = timeline.video.filter((track) => track.group === 'skin-hud');
  const all = members.flatMap((track) => track.clips.map((clip) => clip.id));
  const start = members[0]!.clips[0]!.start;

  it('touches the clips of its tracks that the box covers in time', () => {
    expect(timeline.groups.find((group) => group.id === 'skin-hud')!.collapsed).toBe(true);
    expect(collapsedGroupTouched(timeline, 'skin-hud', start + 100, start + 200).sort()).toEqual(
      [...all].sort(),
    );
    // A box before the clips or after them touches none.
    expect(collapsedGroupTouched(timeline, 'skin-hud', 0, start - 100)).toEqual([]);
    expect(
      collapsedGroupTouched(timeline, 'skin-hud', start + 1_000_000, start + 2_000_000),
    ).toEqual([]);
  });

  it('touches only the clips that overlap the box when the tracks differ in time', () => {
    const shifted = structuredClone(timeline);
    const [first, second] = shifted.video.filter((track) => track.group === 'skin-hud');
    const early = first!.clips[0]!;
    const late = second!.clips[0]!;
    (late as { start: number }).start = early.start + 100_000;
    // Both clips are 10 s or so long: a box on the first one's time misses the moved one.
    const hits = collapsedGroupTouched(shifted, 'skin-hud', early.start + 50, early.start + 60);
    expect(hits).toContain(early.id);
    expect(hits).not.toContain(late.id);
  });

  it('leaves out the clips of locked tracks', () => {
    const locked = structuredClone(timeline);
    const [first] = locked.video.filter((track) => track.group === 'skin-hud');
    first!.locked = true;
    const hits = collapsedGroupTouched(locked, 'skin-hud', start + 100, start + 200);
    expect(hits).not.toContain(first!.clips[0]!.id);
    expect(hits).toHaveLength(all.length - first!.clips.length);
  });
});
