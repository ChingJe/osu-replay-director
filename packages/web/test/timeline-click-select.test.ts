/** What a click with Ctrl or Shift on a clip does to the selection: it toggles the clip. */
import { describe, expect, it, vi } from 'vitest';
import { PointerRouter, togglesSelection } from '../src/studio/timeline/routing.ts';
import type { RouterHost } from '../src/studio/timeline/routing.ts';

/** A press on the clip `id`, with the modifier keys given. */
function clipPress(id: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean }) {
  const node = { dataset: { clip: id } };
  return {
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
    clientX: 0,
    clientY: 0,
    target: { closest: (selector: string) => (selector === '.tl-clip' ? node : null) },
  } as unknown as PointerEvent;
}

/** A router over a timeline with no clips and `selected` selected: only the selection changes. */
function setup(selected: string[]) {
  const select = vi.fn();
  const host = {
    state: { selected: { clips: selected }, timeline: { video: [], audio: [], links: [] }, select },
    pointer: {},
    keys: { clear: () => {}, select: () => {}, selectionOf: () => null },
    audio: { clear: () => {}, select: () => {} },
    focus: () => {},
    razor: () => false,
  } as unknown as RouterHost;
  return { router: new PointerRouter(host), select };
}

describe('togglesSelection', () => {
  it('is true for Ctrl and for Shift, false for neither', () => {
    expect(togglesSelection({ ctrlKey: true, shiftKey: false })).toBe(true);
    expect(togglesSelection({ ctrlKey: false, shiftKey: true })).toBe(true);
    expect(togglesSelection({ ctrlKey: false, shiftKey: false })).toBe(false);
  });
});

describe('a click on a clip', () => {
  it.each([{ ctrl: true }, { shift: true }])('adds an unselected clip with %o', (mods) => {
    const { router, select } = setup(['a']);
    router.press(clipPress('b', mods));
    expect(select).toHaveBeenCalledWith({ clips: ['a', 'b'] });
  });

  it.each([{ ctrl: true }, { shift: true }])('takes a selected clip out with %o', (mods) => {
    const { router, select } = setup(['a', 'b']);
    router.press(clipPress('a', mods));
    expect(select).toHaveBeenCalledWith({ clips: ['b'] });
  });

  it('replaces the selection without a modifier', () => {
    const { router, select } = setup(['a', 'b']);
    router.press(clipPress('c', {}));
    expect(select).toHaveBeenCalledWith({ clips: ['c'] });
  });
});
