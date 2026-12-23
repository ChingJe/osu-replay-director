/**
 * What the arrow keys do while the studio is open: a frame step (five with Shift) wherever the
 * keyboard is, except in a field being typed into; a nudge of the selected clips only while the
 * monitor has the keyboard. They are never left for the player's jump of a second.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTimelineKeymap } from '../src/keys/shortcuts.ts';
import { StudioKeys } from '../src/studio/control/keys.ts';
import type { StudioKeysHost } from '../src/studio/control/keys.ts';

beforeEach(() => {
  vi.stubGlobal('document', { querySelector: () => null, activeElement: null });
  setTimelineKeymap('premiere');
});
afterEach(() => vi.unstubAllGlobals());

interface Setup {
  readonly keys: StudioKeys;
  readonly runTimeline: ReturnType<typeof vi.fn>;
  readonly act: ReturnType<typeof vi.fn>;
  readonly host: StudioKeysHost;
}

function setup(
  opts: { monitorFocused?: boolean; selected?: string[]; open?: boolean } = {},
): Setup {
  const runTimeline = vi.fn();
  const act = vi.fn();
  const host = {
    isOpen: () => opts.open ?? true,
    state: { selected: { clips: opts.selected ?? [] }, dragging: false, lastSelected: 'clip' },
    nudging: { end: vi.fn(), cancel: () => false, active: false },
    workspaces: { thumbnail: false, key: () => false, escape: vi.fn() },
    zoom: { key: () => false },
    monitor: { focused: opts.monitorFocused ?? false, cancel: () => false },
    timeline: { dragging: false, razorOn: false, cancel: () => false, setRazor: vi.fn() },
    preview: { playing: false, pause: vi.fn() },
    act,
    runTimeline,
  } as unknown as StudioKeysHost;
  return { keys: new StudioKeys(host), runTimeline, act, host };
}

function arrow(code: string, shiftKey = false, target: object | null = null) {
  const event = {
    code,
    key: code,
    shiftKey,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    target: target ?? { closest: () => null, matches: () => false },
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  };
  return event;
}

describe('a studio key held down', () => {
  it.each([
    // Snap: the player has a key of its own there (the next marker).
    ['a key of the timeline', 'KeyN', false],
    ['the key that plays the whole video', 'KeyP', false],
  ])('acts once and is not left to the player: %s', (_name, code, shift) => {
    setTimelineKeymap('resolve');
    const { keys, runTimeline, act } = setup();
    keys.key(arrow(code, shift) as unknown as KeyboardEvent);
    const again = { ...arrow(code, shift), repeat: true };
    keys.key(again as unknown as KeyboardEvent);
    expect(runTimeline.mock.calls.length + act.mock.calls.length).toBe(1);
    expect(again.stopPropagation).toHaveBeenCalled();
    expect(again.preventDefault).toHaveBeenCalled();
  });
});

describe('Esc held down in the studio', () => {
  it('takes a drag back and does nothing more until it is pressed again', () => {
    const { keys, host } = setup({ selected: ['a'] });
    const deselectAll = vi.fn();
    const cancel = vi.fn(() => true);
    Object.assign(host.state, { deselectAll, hasSelection: true });
    Object.assign(host.timeline, { cancel });
    keys.key(arrow('Escape') as unknown as KeyboardEvent);
    cancel.mockReturnValue(false);
    const again = { ...arrow('Escape'), repeat: true };
    keys.key(again as unknown as KeyboardEvent);
    expect(again.stopPropagation).toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(deselectAll).not.toHaveBeenCalled();
    keys.key(arrow('Escape') as unknown as KeyboardEvent);
    expect(deselectAll).toHaveBeenCalledTimes(1);
  });
});

describe('the arrow keys in the studio', () => {
  it('step a frame from anywhere, and take the key from the player', () => {
    const { keys, runTimeline } = setup();
    const event = arrow('ArrowRight');
    keys.key(event as unknown as KeyboardEvent);
    expect(runTimeline).toHaveBeenCalledWith({ type: 'frame', frames: 1 }, false);
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  it('step five frames with Shift', () => {
    const { keys, runTimeline } = setup();
    keys.key(arrow('ArrowLeft', true) as unknown as KeyboardEvent);
    expect(runTimeline).toHaveBeenCalledWith({ type: 'frame', frames: -5 }, false);
  });

  it('go to the edit points with up and down', () => {
    const { keys, runTimeline } = setup();
    keys.key(arrow('ArrowDown') as unknown as KeyboardEvent);
    expect(runTimeline).toHaveBeenCalledWith({ type: 'editPoint', direction: 'next' }, false);
  });

  it('nudge the selected clips while the monitor has the keyboard', () => {
    const { keys, runTimeline, act } = setup({ monitorFocused: true, selected: ['a'] });
    keys.key(arrow('ArrowRight') as unknown as KeyboardEvent);
    expect(runTimeline).not.toHaveBeenCalled();
    expect(act).toHaveBeenCalledWith({ type: 'nudge', dx: 1, dy: 0 });
  });

  it('step a frame on the monitor when nothing is selected', () => {
    const { keys, runTimeline, act } = setup({ monitorFocused: true, selected: [] });
    keys.key(arrow('ArrowRight') as unknown as KeyboardEvent);
    expect(runTimeline).toHaveBeenCalledWith({ type: 'frame', frames: 1 }, false);
    expect(act).not.toHaveBeenCalled();
  });

  it('are swallowed, not left to the player, when no timeline key uses them', () => {
    const { keys, runTimeline, act } = setup();
    const event = arrow('ArrowUp', true);
    keys.key(event as unknown as KeyboardEvent);
    expect(runTimeline).not.toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('are left to a field being typed into', () => {
    const { keys, runTimeline, act } = setup();
    const field = { closest: () => null, matches: (s: string) => s.startsWith('input') };
    const event = arrow('ArrowLeft', false, field);
    keys.key(event as unknown as KeyboardEvent);
    expect(runTimeline).not.toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
  });

  describe('on a slider that has the keyboard', () => {
    const slider = {
      closest: () => null,
      matches: (s: string) =>
        s.split(', ').some((one) => one === 'input' || one.endsWith('range"]')),
    };

    it.each([
      ['ArrowRight', false],
      ['ArrowLeft', true],
      ['Home', false],
    ])('%s (Shift: %s) moves it, and the player behind it stays where it is', (code, shift) => {
      const { keys, runTimeline, act } = setup();
      const event = arrow(code, shift, slider);
      keys.key(event as unknown as KeyboardEvent);
      expect(event.stopPropagation).toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(runTimeline).not.toHaveBeenCalled();
      expect(act).not.toHaveBeenCalled();
    });

    it.each(['ctrlKey', 'altKey'])('go on to the window with %s', (modifier) => {
      const { keys } = setup();
      const event = { ...arrow('ArrowRight', false, slider), [modifier]: true };
      keys.key(event as unknown as KeyboardEvent);
      expect(event.stopPropagation).not.toHaveBeenCalled();
    });
  });

  it('are not the studio’s while it is closed', () => {
    const { keys, runTimeline, act } = setup({ open: false });
    const event = arrow('ArrowRight');
    keys.key(event as unknown as KeyboardEvent);
    expect(runTimeline).not.toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });
});
