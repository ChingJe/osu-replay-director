/** What the box dragged from empty space does to the selection. */
import { describe, expect, it } from 'vitest';
import { marqueeMode, selectionAfterBox } from '../src/studio/timeline/marquee.ts';
import type { TimelineSelection } from '../src/project/studio-state.ts';

const base = (clips: string[], rest: Partial<TimelineSelection> = {}): TimelineSelection => ({
  clips,
  tracks: [],
  groups: [],
  unit: null,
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

  it('drops selected tracks and groups when it touches clips: clips and rows are not mixed', () => {
    const picked = base(['a'], { tracks: ['v2'], groups: ['cam'] });
    for (const mode of ['add', 'toggle'] as const) {
      expect(selectionAfterBox(picked, ['b'], mode)).toEqual({ clips: ['a', 'b'] });
    }
  });

  it('changes nothing when it touches nothing, whatever is selected', () => {
    const picked = base([], { groups: ['cam'] });
    for (const mode of ['add', 'toggle'] as const) {
      expect(selectionAfterBox(picked, [], mode)).toEqual({
        clips: [],
        tracks: [],
        groups: ['cam'],
      });
    }
  });

  it('gives the same selection again when the box touches the same clips (live updates)', () => {
    const picked = base(['a']);
    const once = selectionAfterBox(picked, ['b'], 'toggle');
    expect(selectionAfterBox(picked, ['b'], 'toggle')).toEqual(once);
  });
});
