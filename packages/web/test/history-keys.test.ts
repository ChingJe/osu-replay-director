/**
 * Undo and redo pressed while the studio's playback loads again (the studio's own keys are gone
 * then): they take the project's history, unless a dialog or a field has the key.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import { followHistoryKeys } from '../src/play/history-keys.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

type Listener = (event: KeyboardEvent) => void;

afterEach(() => vi.unstubAllGlobals());

/** A state with two steps, and keys that follow it while `studio.gone`. */
function rig(dialog = false) {
  const state = newState(
    {
      timeline: newTimeline(undefined, FACTS),
      inOut: { in: null, out: null },
    } as StudioProject,
    FACTS,
  );
  state.commit({ skipIntro: false }, 'First');
  state.commit({ skipIntro: true }, 'Second');
  const listeners: Listener[] = [];
  vi.stubGlobal('document', {
    addEventListener: (_type: string, listener: Listener) => listeners.push(listener),
    querySelector: () => (dialog ? {} : null),
  });
  const studio = { gone: true };
  const toasts: string[] = [];
  let held: typeof state | null = state;
  followHistoryKeys({
    signal: new AbortController().signal,
    state: () => held,
    withoutStudio: () => studio.gone,
    toast: (message) => toasts.push(message),
  });
  expect(listeners).toHaveLength(1);
  /** Presses `code` with Ctrl; returns whether the key was taken. */
  const press = (code: string, extra: Partial<KeyboardEvent> = {}, target: unknown = null) => {
    const event = {
      code,
      key: code.replace('Key', '').toLowerCase(),
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      target,
      ...extra,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    };
    listeners[0]!(event as unknown as KeyboardEvent);
    return event.preventDefault.mock.calls.length > 0;
  };
  return { state, studio, toasts, press, forget: () => (held = null) };
}

describe('the history keys while the playback loads', () => {
  it('undo with Ctrl+Z and redo with Ctrl+Shift+Z and Ctrl+Y, and say what they did', () => {
    const { state, toasts, press } = rig();
    expect(press('KeyZ')).toBe(true);
    expect(press('KeyZ')).toBe(true);
    expect(state.undoLabel).toBeNull();
    expect(press('KeyZ')).toBe(true);
    expect(press('KeyZ', { shiftKey: true })).toBe(true);
    expect(state.undoLabel).toBe('First');
    expect(press('KeyY')).toBe(true);
    expect(state.undoLabel).toBe('Second');
    expect(toasts).toEqual([
      'Undid: Second',
      'Undid: First',
      'Nothing to undo',
      'Redid: First',
      'Redid: Second',
    ]);
  });

  it('leave the keys alone once the playback has loaded, or before it has a project', () => {
    const { state, studio, toasts, press, forget } = rig();
    studio.gone = false;
    expect(press('KeyZ')).toBe(false);
    expect(state.undoLabel).toBe('Second');
    studio.gone = true;
    forget();
    expect(press('KeyZ')).toBe(false);
    expect(state.undoLabel).toBe('Second');
    expect(toasts).toEqual([]);
  });

  it('leave a key to a field typed into, to a dialog, and Ctrl+Z with other modifiers', () => {
    const { state, press } = rig();
    const field = {
      matches: (selector: string) => selector === 'input, textarea',
      closest: () => null,
    };
    expect(press('KeyZ', {}, field)).toBe(false);
    expect(press('KeyZ', { altKey: true })).toBe(false);
    expect(press('KeyZ', { ctrlKey: false })).toBe(false);
    expect(press('KeyA')).toBe(false);
    expect(state.undoLabel).toBe('Second');
    // An open listbox or menu (the Skin menu that began this load) has the key too.
    const menu = {
      matches: () => false,
      closest: (selector: string) => (selector === 'select, .menu' ? {} : null),
    };
    expect(press('KeyZ', {}, menu)).toBe(false);
    expect(state.undoLabel).toBe('Second');
    const inDialog = rig(true);
    expect(inDialog.press('KeyZ')).toBe(false);
    expect(inDialog.state.undoLabel).toBe('Second');
  });
});
