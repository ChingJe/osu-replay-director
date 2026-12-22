/**
 * A press on a fader of the mixer, against stand-ins for the page: it writes to the project it was
 * made on only, and Esc or the screen taken down under it takes it back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropHalfDone, leaveHalfDone } from '../src/project/half-done.ts';
import { Fader } from '../src/studio/mixer/fader.ts';
import { FakeElement, fireOnDocument, installFakeDom } from './fake-dom.ts';
import { newState, newTimeline, FACTS } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

beforeEach(() => {
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
});
afterEach(() => {
  dropHalfDone();
  vi.unstubAllGlobals();
});

/** The master's fader over a project, wired as the mixer wires it, and a pointer on it. */
function masterFader() {
  const project = { ...wholeProject(), timeline: newTimeline(undefined, FACTS) };
  const state = newState(project);
  const fader = new Fader({
    name: 'master',
    label: 'Master volume',
    value: () => ({ value: 0, min: 0, max: 0, mixed: false }),
    live: (db) => void state.previewEdit({ op: 'setMaster', patch: { volumeDb: db } }),
    end: () => state.finish('Master volume'),
    cancel: () => void state.cancel(),
    reset: () => {},
  });
  const element = fader.element as unknown as FakeElement;
  Object.assign(element, {
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
    releasePointerCapture: () => {},
  });
  const fire = (type: string, clientY: number): void => {
    const event = { button: 0, pointerId: 1, clientY, preventDefault: () => {} };
    for (const listener of element.listeners.get(type) ?? []) listener(event as never);
  };
  return {
    state,
    project,
    press: () => fire('pointerdown', 70),
    drag: () => fire('pointermove', 80),
    up: () => fire('pointerup', 80),
  };
}

describe('a press on a fader of the mixer', () => {
  it('writes nothing into another version opened under it', () => {
    const { state, project, press, drag, up } = masterFader();
    press();
    state.reset({ ...project });
    drag();
    up();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('is taken back when the screen is taken down', () => {
    const { state, press, drag } = masterFader();
    press();
    drag();
    expect(state.dragging).toBe(true);
    leaveHalfDone();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('is taken back by Esc, which leaves the selection, and writes nothing at the release', () => {
    const { state, press, drag, up } = masterFader();
    press();
    drag();
    expect(state.dragging).toBe(true);
    // Cancelled: the studio's own Esc, which clears the selection, does not get it.
    expect(fireOnDocument('keydown', { code: 'Escape' })).toBe(true);
    expect(state.dragging).toBe(false);
    drag();
    up();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
    expect(fireOnDocument('keydown', { code: 'Escape' })).toBe(false);
  });
});
